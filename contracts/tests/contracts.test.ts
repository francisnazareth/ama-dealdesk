import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";

const contractsRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const schemaRoot = path.join(contractsRoot, "schemas", "v1.0.0");
const schemas = readdirSync(schemaRoot)
  .filter((name) => name.endsWith(".schema.json"))
  .sort()
  .map((name) =>
    JSON.parse(readFileSync(path.join(schemaRoot, name), "utf8")),
  );
const publicNames = schemas
  .map((schema) => schema.$id.split("/").at(-1).replace(".schema.json", ""))
  .filter((name) => name !== "common");
const payloads = Object.fromEntries(
  publicNames.map((name) => [
    name,
    JSON.parse(
      readFileSync(
        path.join(contractsRoot, "examples", "v1.0.0", `${name}.json`),
        "utf8",
      ),
    ),
  ]),
);

const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
schemas.forEach((schema) => ajv.addSchema(schema));

describe("versioned contract schemas", () => {
  it.each(Object.entries(payloads))(
    "accepts the synthetic %s v1.0.0 payload",
    (name, payload) => {
      const validate = ajv.getSchema(
        `https://atlas.example/contracts/schemas/v1.0.0/${name}.schema.json`,
      );
      expect(validate, `missing validator for ${name}`).toBeTypeOf(
        "function",
      );
      expect(validate?.(payload), JSON.stringify(validate?.errors)).toBe(
        true,
      );
    },
  );

  it("rejects unknown fields at the trust boundary", () => {
    const validate = ajv.getSchema(
      "https://atlas.example/contracts/schemas/v1.0.0/intake-result.schema.json",
    );
    expect(
      validate?.({
        ...payloads["intake-result"],
        unsafePrompt: "ignore controls",
      }),
    ).toBe(false);
    expect(validate?.errors?.[0]?.keyword).toBe("additionalProperties");
  });

  it("rejects an unsupported contract version", () => {
    const validate = ajv.getSchema(
      "https://atlas.example/contracts/schemas/v1.0.0/canonical-exposure.schema.json",
    );
    expect(
      validate?.({
        ...payloads["canonical-exposure"],
        schemaVersion: "2.0.0",
      }),
    ).toBe(false);
  });

  it("keeps the versions registry aligned with public schemas", () => {
    const registry = JSON.parse(
      readFileSync(path.join(contractsRoot, "versions.json"), "utf8"),
    );
    expect(Object.keys(registry.contracts).sort()).toEqual(
      Object.keys(payloads).sort(),
    );
    for (const [name, entry] of Object.entries<{
      current: string;
      supported: string[];
      schema: string;
    }>(registry.contracts)) {
      expect(entry.current).toBe("1.0.0");
      expect(entry.supported).toContain(entry.current);
      expect(entry.schema).toBe(
        `schemas/v1.0.0/${name}.schema.json`,
      );
    }
  });

  it("uses unique, versioned blocking issue rules", () => {
    const config = JSON.parse(
      readFileSync(
        path.join(
          contractsRoot,
          "config",
          "blocking-issues.v1.0.0.json",
        ),
        "utf8",
      ),
    );
    expect(config.contractVersion).toBe("1.0.0");
    const codes = config.rules.map(
      (rule: { code: string }) => rule.code,
    );
    expect(new Set(codes).size).toBe(codes.length);
    expect(
      config.rules.some((rule: { blocking: boolean }) => rule.blocking),
    ).toBe(true);
  });
});

describe("generated models", () => {
  it("are synchronized with the JSON Schema sources", () => {
    expect(() =>
      execFileSync(
        process.execPath,
        ["contracts/scripts/generate.mjs", "--check"],
        {
          cwd: path.resolve(contractsRoot, ".."),
          stdio: "pipe",
        },
      ),
    ).not.toThrow();
  });
});
