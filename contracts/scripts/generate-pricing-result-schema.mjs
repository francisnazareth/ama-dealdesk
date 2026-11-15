import { mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const original = JSON.parse(await readFile(new URL("schemas/v1.2.0/technical-pricing-result.schema.json", root), "utf8"));
const financialFields = [
  "development", "eventsUsed", "exposureAdjustments", "flags", "inputRefs",
  "narrative", "programme", "rateChangeVsPrior", "sensitivities",
];
const reasons = { type: "array", minItems: 1, items: { type: "string", minLength: 1 } };
const priced = structuredClone(original);
for (const key of ["$id", "$schema", "title", "description"]) delete priced[key];
priced.properties.status = { const: "PRICED" };
const amount = { type: "number", minimum: 0 };
const fraction = { type: "number", minimum: 0, maximum: 1 };
const calculationProperties = {
  currency: { type: "string", pattern: "^[A-Z]{3}$" },
  blendWeightVendorA: fraction,
  exposureShock: { type: "number", exclusiveMinimum: 0 },
  exposureBase: amount,
  dataQualityUplift: amount,
  diversificationFactor: fraction,
  costOfCapital: fraction,
  brokerage: fraction,
  internalExpense: fraction,
  netRequiredPremium: amount,
  expenseGrossedPremium: amount,
  reinstatementPremiumPct: amount,
  reinstatementCreditFactor: { type: "number", minimum: 1 },
  indicatedPremium: amount,
  minimumRateOnLine: fraction,
  minimumPremium: amount,
  minimumApplied: { type: "boolean" },
};
priced.properties.layers.items.properties.calculation = {
  description: "Exact applied basis and rounded monetary steps from the deterministic engine. Optional for historical results.",
  type: "object",
  additionalProperties: false,
  properties: calculationProperties,
  required: Object.keys(calculationProperties),
};

function unpriced(status) {
  const schema = structuredClone(priced);
  for (const field of [...financialFields, "termsDraftingRequestRef"]) {
    delete schema.properties[field];
  }
  schema.required = schema.required.filter((field) => !financialFields.includes(field));
  schema.properties.status = { const: status };
  schema.properties.layers.maxItems = 0;
  schema.properties.underwriterDecision = { type: "null" };
  schema.properties.blockedReasons = reasons;
  schema.required.push("blockedReasons");
  if (status === "BLOCKED_PRECONDITION") {
    Object.assign(schema.properties, { reasons, preconditionFailures: reasons });
    schema.required.push("reasons", "preconditionFailures");
    schema.properties.auditEvents.items.properties.details.properties.failures = reasons;
  } else {
    schema.properties.processingErrors = reasons;
    schema.required.push("processingErrors");
  }
  return schema;
}

const schema = {
  $schema: original.$schema,
  $id: "https://atlas.example/contracts/schemas/v1.7.0/technical-pricing-result.schema.json",
  title: "TechnicalPricingResult",
  description: "Closed status-specific pricing results. Only PRICED results carry financial calculations; blocked and failed results carry explicit reasons.",
  type: "object",
  properties: { docType: { const: "TechnicalPricingResult" } },
  $defs: {
    PricedTechnicalPricingResult: priced,
    BlockedTechnicalPricingResult: unpriced("BLOCKED_PRECONDITION"),
    FailedTechnicalPricingResult: unpriced("ERROR"),
  },
  oneOf: ["PricedTechnicalPricingResult", "BlockedTechnicalPricingResult", "FailedTechnicalPricingResult"]
    .map((name) => ({ $ref: `#/$defs/${name}` })),
};
await mkdir(new URL("schemas/v1.7.0/", root), { recursive: true });
await writeFile(new URL("schemas/v1.7.0/technical-pricing-result.schema.json", root), `${JSON.stringify(schema, null, 2)}\n`);
console.log("Generated v1.7.0 status-specific pricing-result schema.");
