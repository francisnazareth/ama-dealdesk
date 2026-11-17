import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";
import {
  collectReferenceData,
  getReferenceRepository,
  summarizeReferenceData,
} from "../server/treaty-reference-data.mjs";

async function main() {
  const { values } = parseArgs({
    options: {
      "dry-run": { type: "boolean", default: false },
      verify: { type: "boolean", default: false },
      revalidate: { type: "boolean", default: false },
      refresh: { type: "boolean", default: false },
      "migrate-seeds": { type: "boolean", default: false },
      plan: { type: "boolean", default: false },
      scenario: { type: "string", multiple: true },
      credential: { type: "string", default: "default" },
      help: { type: "boolean", default: false },
    },
    allowPositionals: false,
  });
  if (values.help) {
    console.log("Usage: npm run reference:import -- [--dry-run] [--verify] [--revalidate | --refresh [--plan] | --migrate-seeds] [--scenario property-rmv|agri-agravis|agri-nordmarsch] [--credential default|azure-cli]");
    return;
  }
  if (!["default", "azure-cli"].includes(values.credential)) {
    throw new Error("--credential must be default or azure-cli");
  }
  if ((values.refresh && values.revalidate) || (values.plan && (!values.refresh || values["dry-run"]))) {
    throw new Error("--plan requires --refresh; --refresh, --revalidate and offline --dry-run/--plan modes cannot be combined.");
  }
  if (values["migrate-seeds"] && (values.refresh || values.revalidate)) {
    throw new Error("--migrate-seeds cannot be combined with --refresh or --revalidate.");
  }
  if (values.refresh && (values.scenario?.length !== 1 || values.scenario[0] !== "agri-nordmarsch")) {
    throw new Error("--refresh requires exactly --scenario agri-nordmarsch.");
  }
  const collection = await collectReferenceData({
    ...(values.scenario ? { scenarios: values.scenario } : {}),
  });
  const migration = values["migrate-seeds"]
    ? JSON.parse(await readFile(new URL("../appsettings/reference-seed-migrations.v2026.11.json", import.meta.url), "utf8"))
    : undefined;
  console.log(JSON.stringify({
    mode: values["dry-run"] ? "dry-run (no Cosmos calls)"
      : values.refresh ? "explicit canonical demo refresh"
      : values.revalidate ? "immutable canonical revalidation"
      : migration ? "allowlisted seed migration" : "create-only import",
    ...(migration ? { migrationId: migration.id } : {}),
    ...summarizeReferenceData(collection),
  }, null, 2));
  if (values["dry-run"]) return;
  const repository = await getReferenceRepository({ credential: values.credential });
  const result = values.refresh
    ? await repository.refreshDemo(collection.envelopes, { dryRun: values.plan, verify: values.verify })
    : values.revalidate
    ? await repository.revalidate(collection.envelopes, { verify: values.verify })
    : await repository.import(collection.envelopes, {
      verify: values.verify, migration, migrationClientId: process.env.AZURE_CLIENT_ID,
    });
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
