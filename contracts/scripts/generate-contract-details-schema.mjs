import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = async path => JSON.parse(await readFile(join(root, path), "utf8"));
const fields = await read("config/contract-fields.json");
const schema = await read("schemas/v1.10.0/terms-draft.schema.json");
schema.$id = schema.$id.replace("v1.10.0", "v1.11.0");
schema.properties.contractFields = {
  type: "object",
  additionalProperties: false,
  properties: Object.fromEntries(Object.keys(fields).map(field => [
    field, { type: "string", minLength: 1, maxLength: 20000 },
  ])),
};
schema.properties.escalations.items.properties.parameter = { type: "string" };
schema.properties.auditEvents.items.properties.details.properties.contractFieldChanges = {
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["field", "before", "after"],
    properties: {
      field: { enum: Object.keys(fields) },
      before: { type: ["string", "null"] },
      after: { type: ["string", "null"] },
    },
  },
};
schema.properties.auditEvents.items.properties.details.properties.decidedByUserId = { type: "string" };
await mkdir(join(root, "schemas/v1.11.0"), { recursive: true });
await writeFile(join(root, "schemas/v1.11.0/terms-draft.schema.json"), `${JSON.stringify(schema, null, 2)}\n`);
