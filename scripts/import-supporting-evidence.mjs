import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { CosmosWorkflow } from "../server/cosmos-workflow.mjs";
import {
  createSupportingEvidenceRecord,
  importSupportingEvidence,
} from "../server/supporting-evidence.mjs";
import {
  collectReferenceData,
  getReferenceRepository,
  REPOSITORY_ROOT,
} from "../server/treaty-reference-data.mjs";

async function main() {
  const { values } = parseArgs({
    options: {
      source: { type: "string", multiple: true },
      "as-of-date": { type: "string", default: new Date().toISOString().slice(0, 10) },
      "dry-run": { type: "boolean", default: false },
      verify: { type: "boolean", default: false },
      output: { type: "string" },
      credential: { type: "string", default: "default" },
    },
  });
  const intakeProject = join(
    REPOSITORY_ROOT, "services", "submission-intake", "src", "submission_intake",
  );
  const parsed = spawnSync("uv", [
    "run", "--project", intakeProject, "python",
    join(REPOSITORY_ROOT, "scripts", "prepare-supporting-evidence.py"),
    ...(values.source ?? [join("sample-documents", "agravis")]).flatMap(
      (source) => ["--source", resolve(source)],
    ),
    "--as-of-date", values["as-of-date"],
  ], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024, windowsHide: true });
  if (parsed.error) throw parsed.error;
  if (parsed.status !== 0) {
    throw new Error(`Supporting-evidence parsing failed:\n${parsed.stderr || parsed.stdout}`);
  }
  const artifact = JSON.parse(parsed.stdout);
  let repository;
  if (values["dry-run"]) {
    const collection = await collectReferenceData();
    repository = {
      findBySourceType: async (scenarioId, docType) => collection.envelopes.filter(
        (row) => row.partitionKey === scenarioId && row.document.docType === docType,
      ),
    };
  } else {
    repository = await getReferenceRepository({ credential: values.credential });
  }
  const programme = await new CosmosWorkflow(repository).programme({ umr: artifact.umr });
  const record = createSupportingEvidenceRecord(artifact, {
    ...programme,
    umr: programme.treaty.umr,
    underwritingYear: Number(programme.treaty.inception.slice(0, 4)),
  });
  if (values.output) {
    await writeFile(resolve(values.output), `${JSON.stringify(record, null, 2)}\n`, { flag: "wx" });
  }
  console.log(JSON.stringify(values["dry-run"]
    ? { mode: "dry-run (no Cosmos calls)", id: record.id, sourceFiles: record.sourceFiles.length }
    : await importSupportingEvidence(repository.container, record, { verify: values.verify }), null, 2));
}

main().catch((error) => {
  console.error(error.message);
  if (error.errors) console.error(JSON.stringify(error.errors));
  process.exitCode = 1;
});
