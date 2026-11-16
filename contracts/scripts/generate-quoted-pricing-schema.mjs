import { mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const schema = JSON.parse(await readFile(new URL("schemas/v1.7.0/technical-pricing-result.schema.json", root), "utf8"));
schema.$id = "https://atlas.example/contracts/schemas/v1.10.0/technical-pricing-result.schema.json";
const priced = schema.$defs.PricedTechnicalPricingResult;
const number = { type: "number" };
const nullableNumber = { type: ["number", "null"] };
const quoteProperties = {
  brokerRol: number, technicalRol: number, engineCounterOfferRol: nullableNumber,
  quotedRol: { type: "number", exclusiveMinimum: 0 },
  quotedPremium: { type: "number", minimum: 0 }, adequacy: number,
  decision: { enum: ["ACCEPT_BROKER_TERMS", "COUNTER_OFFER", "DECLINE"] },
  status: { enum: ["CONFIRMED", "ESCALATED"] },
};
for (const variant of priced.properties.underwriterDecision.anyOf.filter(item => item.type === "object")) {
  Object.assign(variant.properties.layers.items.properties, quoteProperties);
  variant.properties.layers.items.properties.agreedRateOnLine = nullableNumber;
  variant.properties.programme = {
    type: "object", additionalProperties: false,
    properties: { totalQuotedPremium: number, totalTechnicalPremium: number, programmeAdequacy: number },
    required: ["totalQuotedPremium", "totalTechnicalPremium", "programmeAdequacy"],
  };
}
Object.assign(priced.properties.auditEvents.items.properties.details.properties, {
  agreedRateOnLine: nullableNumber, beforeQuotedRol: nullableNumber, afterQuotedRol: number,
  brokerRol: number, technicalRol: number, adequacy: number,
  decision: quoteProperties.decision, rule: { type: "string" }, requiredRole: { type: "string" },
});
await mkdir(new URL("schemas/v1.10.0/", root), { recursive: true });
await writeFile(new URL("schemas/v1.10.0/technical-pricing-result.schema.json", root), `${JSON.stringify(schema, null, 2)}\n`);
const terms = JSON.parse(await readFile(new URL("schemas/v1.5.0/terms-drafting-request.schema.json", root), "utf8"));
terms.$id = "https://atlas.example/contracts/schemas/v1.10.0/terms-drafting-request.schema.json";
terms.$defs.TermsDraftingDocumentRequestLayerDecisionsItem.properties.quotedPremium = {
  type: "number", exclusiveMinimum: 0,
  description: "Server-computed premium from the confirmed quoted ROL and pricing layer limit.",
};
await writeFile(new URL("schemas/v1.10.0/terms-drafting-request.schema.json", root), `${JSON.stringify(terms, null, 2)}\n`);
const draft = JSON.parse(await readFile(new URL("schemas/v1.3.0/terms-draft.schema.json", root), "utf8"));
draft.$id = "https://atlas.example/contracts/schemas/v1.10.0/terms-draft.schema.json";
draft.properties.layers.items.properties.depositPremium = number;
draft.properties.premium.properties.depositPremiumTotal = number;
await writeFile(new URL("schemas/v1.10.0/terms-draft.schema.json", root), `${JSON.stringify(draft, null, 2)}\n`);
