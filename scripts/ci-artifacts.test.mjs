// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";
import { artifactImage, transferArtifact } from "./ci-artifacts.mjs";

describe("private CI package transfers", () => {
  it("pushes only the tested payload and removes the isolated build context", () => {
    const directory = mkdtempSync(join(tmpdir(), "atlas-artifact-test-"));
    const file = join(directory, "web-app.tar.gz");
    writeFileSync(file, "tested archive");
    let context;
    const run = vi.fn(args => {
      if (args[0] === "build") {
        context = args.at(-1);
        expect(readFileSync(join(context, "web-app.tar.gz"), "utf8")).toBe("tested archive");
        expect(readFileSync(join(context, "Dockerfile"), "utf8")).toContain("FROM scratch");
      }
    });
    try {
      transferArtifact("push", "web-package", "a".repeat(40), file, { run });
      expect(run).toHaveBeenLastCalledWith(["push", artifactImage("web-package", "a".repeat(40))]);
      expect(existsSync(context)).toBe(false);
    } finally { unlinkSync(file); rmdirSync(directory); }
  });

  it("extracts a package without executing it and cleans up its exact container on failure", () => {
    const id = "c".repeat(64);
    const run = vi.fn(args => {
      if (args[0] === "create") return id;
      if (args[0] === "cp") throw new Error("copy failed");
    });
    expect(() => transferArtifact("pull", "ci-plan", "b".repeat(40), "plan.json", { run })).toThrow("copy failed");
    expect(run).toHaveBeenCalledWith(["cp", `${id}:/release-plan.json`, "plan.json"]);
    expect(run).toHaveBeenLastCalledWith(["rm", id]);
    expect(run.mock.calls.some(([args]) => args[0] === "run" || args[0] === "start")).toBe(false);
  });

  it("rejects arbitrary registries and mutable source artifact tags", () => {
    expect(() => artifactImage("other", "a".repeat(40))).toThrow("recognized");
    expect(() => artifactImage("web-package", "latest")).toThrow("exact commit");
  });
});
