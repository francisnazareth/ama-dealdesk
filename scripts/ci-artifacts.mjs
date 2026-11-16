import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function artifactImage(repository, tag) {
  if (!["ci-plan", "release-state", "web-package"].includes(repository) || !/^(main|[a-f0-9]{40})$/.test(tag)
    || (tag === "main" && repository !== "release-state")) {
    throw new Error("A recognized CI artifact repository and exact commit tag are required.");
  }
  return `acratlasce7a58d1.azurecr.io/${repository}:${tag}`;
}

export function transferArtifact(operation, repository, tag, file, {
  run = (args, capture = false) => execFileSync("docker", args, { encoding: "utf8", stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit" }),
} = {}) {
  const image = artifactImage(repository, tag);
  const name = repository === "web-package" ? "web-app.tar.gz" : "release-plan.json";
  if (operation === "pull") {
    run(["pull", image]);
    const container = run(["create", image, "/unused"], true).trim();
    if (!/^[a-f0-9]{64}$/.test(container)) throw new Error("Docker did not return an artifact container ID.");
    try { run(["cp", `${container}:/${name}`, file]); }
    finally { run(["rm", container]); }
  } else if (operation === "push") {
    const directory = mkdtempSync(join(tmpdir(), "atlas-artifact-"));
    const payload = join(directory, name);
    const dockerfile = join(directory, "Dockerfile");
    try {
      copyFileSync(file, payload);
      writeFileSync(dockerfile, `FROM scratch\nCOPY ${name} /${name}\n`);
      run(["build", "--tag", image, directory]);
      run(["push", image]);
    } finally {
      for (const path of [payload, dockerfile]) {
        try { unlinkSync(path); } catch (error) { if (error.code !== "ENOENT") throw error; }
      }
      rmdirSync(directory);
    }
  } else {
    throw new Error("CI artifact operation must be push or pull.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { transferArtifact(...process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
