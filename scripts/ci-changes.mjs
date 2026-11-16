import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const components = {
  intake: { repository: "submission-intake", directory: "services/submission-intake/src/submission_intake" },
  orchestrator: { repository: "treaty-orchestrator", directory: "services/orchestrator/src/orchestrator" },
  reference: { repository: "reference-data", dockerfile: "scripts/reference-data.Dockerfile" },
};
const registry = "acratlasce7a58d1.azurecr.io";
const shaPattern = /^[a-f0-9]{40}$/;
const flags = ["node", "web", "intake", "orchestrator", "reference", "infra", "frontend_only", "deploy"];
const isDocumentation = path => path === "README.md" || path.endsWith("/README.md")
  || (!path.includes("/") && path.endsWith(".md")) || path.startsWith("docs/") || path.startsWith(".azure/");
const isFrontend = path => /^(src\/|public\/|audio\/)/.test(path) && path !== "src/underwriters.json";

export function releasePlan(files, sha, baseline) {
  if (!shaPattern.test(sha)) throw new Error("CI requires an exact commit SHA.");
  const plan = { version: 1, sha, ...Object.fromEntries(flags.map(flag => [flag, false])) };
  const all = () => { for (const flag of ["node", "web", ...Object.keys(components)]) plan[flag] = true; };
  if (files === null) all();
  for (const path of files ?? []) {
    if (isDocumentation(path)) continue;
    if (/^(\.github\/workflows\/|scripts\/ci-changes|contracts\/)/.test(path)
      || /^(package(-lock)?\.json|\.dockerignore)$/.test(path)) {
      all();
    } else if (path.startsWith("services/submission-intake/")) {
      plan.intake = true;
    } else if (path.startsWith("services/orchestrator/")) {
      plan.orchestrator = true;
    } else if (/^(exposure-reconstruction-data-seed|technical-pricing-seed|terms-drafting-seed|model-governance-seed|sample-documents)\//.test(path)) {
      plan.node = plan.web = plan.orchestrator = plan.reference = true;
    } else if (path.startsWith("infra/")) {
      plan.node = plan.infra = true;
    } else if (/^(scripts\/|server\/|src\/|public\/|audio\/|appsettings\/)/.test(path)
      || /^(server\.mjs|index\.html|vite\.config\.ts|tsconfig.*\.json|eslint\.config\.js)$/.test(path)) {
      plan.node = plan.web = true;
      if (["server/treaty-reference-data.mjs", "scripts/import-treaty-reference-data.mjs", "scripts/reference-data.Dockerfile"].includes(path)) {
        plan.reference = true;
      }
      if (path === "scripts/export-search-settings.py") plan.intake = true;
    } else {
      all();
    }
  }
  plan.frontend_only = plan.web && files !== null && files.every(path => isDocumentation(path) || isFrontend(path));
  plan.deploy = plan.web || Object.keys(components).some(component => plan[component]);
  plan.images = Object.fromEntries(Object.entries(components).map(([component, settings]) => [
    component, plan[component] ? `${registry}/${settings.repository}:${sha}` : baseline?.images?.[component] ?? `${registry}/${settings.repository}:${sha}`,
  ]));
  return plan;
}

export function validateReleasePlan(plan, sha) {
  if (plan?.version !== 1 || !shaPattern.test(sha) || plan.sha !== sha
    || flags.some(flag => typeof plan[flag] !== "boolean")) {
    throw new Error("Release plan does not match the successful CI commit or schema.");
  }
  for (const [component, settings] of Object.entries(components)) {
    const image = plan.images?.[component];
    if (typeof image !== "string" || !image.startsWith(`${registry}/${settings.repository}:`)
      || !shaPattern.test(image.slice(image.lastIndexOf(":") + 1))) {
      throw new Error(`Release plan has an invalid ${component} image.`);
    }
  }
  if (plan.deploy !== (plan.web || Object.keys(components).some(component => plan[component]))) {
    throw new Error("Release plan has inconsistent deployment flags.");
  }
  return plan;
}

const run = (command, args) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function lastRelease() {
  const repository = process.env.GITHUB_REPOSITORY;
  const runs = JSON.parse(run("gh", ["run", "list", "--repo", repository, "--workflow", "main_ama-dealdesk-adafc151.yml",
    "--branch", "main", "--status", "success", "--limit", "1", "--json", "databaseId"]));
  if (!runs.length) {
    console.log("No successful release baseline; validating and building all components.");
    return undefined;
  }
  const { artifacts } = JSON.parse(run("gh", ["api", `repos/${repository}/actions/runs/${runs[0].databaseId}/artifacts`]));
  if (!artifacts.some(artifact => artifact.name === "release-state" && !artifact.expired)) {
    console.log("No compatible release-state artifact; validating and building all components.");
    return undefined;
  }
  const directory = mkdtempSync(join(tmpdir(), "atlas-release-"));
  const file = join(directory, "release-plan.json");
  try {
    run("gh", ["run", "download", String(runs[0].databaseId), "--repo", repository, "--name", "release-state", "--dir", directory]);
    const baseline = JSON.parse(readFileSync(file, "utf8"));
    return validateReleasePlan(baseline, baseline.sha);
  } finally {
    // The artifact contains exactly this one file; never recursively remove an unknown download.
    if (existsSync(file)) unlinkSync(file);
    rmdirSync(directory);
  }
}

function outputs(plan) {
  const build = Object.entries(components).filter(([component]) => plan[component]).map(([component, settings]) => ({
    component, image: plan.images[component], directory: settings.directory ?? "",
    dockerfile: settings.dockerfile ?? `${settings.directory}/Dockerfile`,
  }));
  const values = { ...Object.fromEntries(flags.map(flag => [flag, plan[flag]])), build: JSON.stringify(build) };
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join(""));
  if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV,
    Object.entries(plan.images).map(([component, image]) => `${component.toUpperCase()}_IMAGE=${image}\n`).join(""));
  console.log(JSON.stringify({ sha: plan.sha, ...values, images: plan.images }, null, 2));
}

function main() {
  const sha = process.env.CI_HEAD_SHA;
  if (process.argv[2] === "--release-plan") {
    outputs(validateReleasePlan(JSON.parse(readFileSync(process.argv[3], "utf8")), sha));
    return;
  }
  const baseline = process.env.GITHUB_EVENT_NAME === "pull_request"
    ? { sha: process.env.CI_BASE_SHA } : lastRelease();
  let files = null;
  if (baseline && process.env.GITHUB_EVENT_NAME !== "workflow_dispatch") {
    const ancestor = execFileSync("git", ["merge-base", sha, baseline.sha], { encoding: "utf8" }).trim();
    if (ancestor === baseline.sha) {
      files = run("git", ["diff", "--no-renames", "--name-only", "-z", baseline.sha, sha]).split("\0").filter(Boolean);
    } else {
      console.log("Release baseline is not an ancestor; validating and building all components.");
    }
  }
  const plan = validateReleasePlan(releasePlan(files, sha, baseline), sha);
  writeFileSync(join(process.env.RUNNER_TEMP, "release-plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
  outputs(plan);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
