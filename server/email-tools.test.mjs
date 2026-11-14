// @vitest-environment node
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { validateEmail } from "./email-intake.mjs";

const execute = promisify(execFile);
const fixture = JSON.parse(await readFile(new URL("./fixtures/email-submission.json", import.meta.url), "utf8"));
const windows = process.platform === "win32";
const shells = windows ? [
  ["PowerShell default ID", "C:\\Program Files\\PowerShell\\7\\pwsh.exe", "send-test-submission.ps1", false],
  ["Bash custom ID", "C:\\Program Files\\Git\\bin\\bash.exe", "send-test-submission.sh", true],
].filter(([, executable]) => existsSync(executable)) : [["Bash custom ID", "bash", "send-test-submission.sh", true]];
let directory, server, origin, received;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "atlas-mail-tools-"));
  await mkdir(join(directory, "scripts"));
  const inputs = join(directory, "sample-documents", "nordmarsch-inputs");
  await mkdir(join(inputs, "nordmarsch-seed-data"), { recursive: true });
  for (const file of fixture.files) await writeFile(join(inputs, file.name), Buffer.from(file.contentBytes, "base64"));
  await writeFile(join(inputs, "README.md"), "Not an attachment.");
  await writeFile(join(inputs, "nordmarsch-seed-data.zip"), "Reference data, not an attachment.");
  await writeFile(join(inputs, "nordmarsch-seed-data", "00_treaty_lineage.json"), "{}");
  server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    received = { path: request.url, key: request.headers["x-atlas-intake-key"], body: JSON.parse(Buffer.concat(chunks).toString()) };
    response.writeHead(202, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ submissionId: "SUB-TOOLS", status: "accepted" }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}/`;
});
afterEach(async () => {
  server?.closeAllConnections();
  if (server) await new Promise(resolve => server.close(resolve));
  if (directory) await rm(directory, { recursive: true, force: true });
});
it.each(shells)("%s sends all five documents with correct bytes, size, fields and key", async (_label, executable, script, override) => {
  const target = join(directory, "scripts", script), messageId = override ? "<custom-test@caldova>" : "<demo-001@caldova>";
  await copyFile(new URL(`../scripts/${script}`, import.meta.url), target);
  const args = [...(script.endsWith(".ps1") ? ["-NoProfile", "-File"] : []), target, "-BaseUrl", origin, "-Key", "tools-test-key",
    ...(override ? ["-MessageId", messageId] : [])];
  const result = await execute(executable, args);
  expect(result.stdout).toContain("accepted");
  expect(received.path).toBe("/api/intake/submissions");
  expect(received.key).toBe("tools-test-key");
  expect(received.body.internetMessageId).toBe(messageId);
  expect(validateEmail(received.body).umr).toBe(fixture.umr);
  expect(received.body.files).toHaveLength(5);
  for (const file of received.body.files) {
    const expected = fixture.files.find(item => item.name === file.name);
    expect(file).toEqual(expected);
  }
}, 15_000);
