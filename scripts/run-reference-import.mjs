import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";

const execute = promisify(execFile);
const runAzure = async args => (await execute("az", args, { timeout: 30_000 })).stdout;
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

export async function runReferenceImport(resourceGroup, jobName, image, {
  run = runAzure, timeoutMs = 660_000, intervalMs = 10_000,
  wait = sleep, now = Date.now, log = console.log,
} = {}) {
  if (!resourceGroup || !jobName || !image) {
    throw new Error("Reference import requires a resource group, job name and immutable image.");
  }
  const executionName = (await run([
    "containerapp", "job", "start", "--resource-group", resourceGroup,
    "--name", jobName, "--container-name", "reference-import",
    "--image", image, "--query", "name", "--output", "tsv",
  ])).trim();
  if (!executionName) throw new Error("Reference import did not return an execution name.");
  log(`Reference import started: ${executionName}`);
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    const executions = JSON.parse(await run([
      "containerapp", "job", "execution", "list",
      "--resource-group", resourceGroup, "--name", jobName, "--output", "json",
    ]));
    const status = executions.find(execution => execution.name === executionName)?.properties?.status;
    if (status === "Succeeded") {
      log(`Reference import and read-back verification succeeded: ${executionName}`);
      return;
    }
    if (["Failed", "Stopped", "Degraded", "Canceled", "Cancelled"].includes(status)) {
      throw new Error(`Reference import ${executionName} ${status}; inspect the job logs before deploying the application.`);
    }
    log(`Waiting for reference import ${executionName}: ${status ?? "pending"}`);
    await wait(Math.max(0, Math.min(intervalMs, deadline - now())));
  }
  throw new Error(`Reference import ${executionName} timed out after ${timeoutMs / 1000}s; application deployment is blocked.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runReferenceImport(...process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
