import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = async name => JSON.parse(await readFile(join(root, "schemas", "v1.12.0", `${name}.schema.json`), "utf8"));
const string = { type: "string", minLength: 1 };
const timestamp = { type: "string", format: "date-time" };
const nullable = schema => ({ anyOf: [schema, { type: "null" }] });
const object = properties => ({ type: "object", additionalProperties: false, properties, required: Object.keys(properties) });
const state = await read("treaty-bind-state");
const approval = await read("bind-approval");
const snapshot = state.properties.boundSnapshot.anyOf[0];
snapshot.properties.draft.properties.premium.properties.minimumAndDeposit.type = "number";
snapshot.properties.quoteTerms = object({
  validUntil: { type: "string", format: "date" }, firmOrderRequiredBy: { type: "string", format: "date" },
});
const identity = state.properties.requestedBy.anyOf[0];
state.properties.status.enum = ["DRAFT", "PENDING_FOUR_EYES", "QUOTE_APPROVED", "QUOTE_RELEASED", "FIRM_ORDER_RECEIVED", "BOUND"];
Object.assign(state.properties, {
  approvedSnapshot: nullable(snapshot), approvedTermsHash: nullable(string),
  quoteRelease: nullable(object({
    releasedBy: identity, releasedAt: timestamp, termsHash: string,
    channel: { enum: ["outlook-draft", "clipboard"] }, messageId: nullable(string), webLink: nullable(string),
  })),
  firmOrder: nullable(object({
    date: { type: "string", format: "date" }, brokerReference: string,
    recordedBy: identity, recordedAt: timestamp, snapshot, baseTermsHash: string, termsHash: string,
  })),
  outlookDraft: nullable(object({
    pending: { type: "boolean" }, termsHash: string, requestedBy: identity,
    messageId: nullable(string), webLink: nullable(string),
  })),
  boundBy: nullable(identity), boundAt: nullable(timestamp), reapprovalRequired: { type: "boolean" },
});
state.required = Object.keys(state.properties);
approval.properties.snapshot = snapshot;
const directory = join(root, "schemas", "v1.13.0");
await mkdir(directory, { recursive: true });
for (const [name, schema] of [["treaty-bind-state", state], ["bind-approval", approval]]) {
  schema.$id = `https://atlas.example/contracts/schemas/v1.13.0/${name}.schema.json`;
  schema.properties.schemaVersion.const = "1.13.0";
  await writeFile(join(directory, `${name}.schema.json`), `${JSON.stringify(schema, null, 2)}\n`);
}
