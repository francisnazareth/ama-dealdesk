import { readFile, writeFile, mkdir } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const read = async (version, name) => JSON.parse(await readFile(new URL(`schemas/v${version}/${name}.schema.json`, root), "utf8"));
const write = async (name, value) => writeFile(new URL(`schemas/v1.6.0/${name}.schema.json`, root), `${JSON.stringify(value, null, 2)}\n`);
const string = { type: "string" };
const number = { type: "number" };
const integer = { type: "integer" };
const nullableNumber = { type: ["number", "null"] };
const date = { type: "string", format: "date" };
const ref = (name) => ({ $ref: `#/$defs/${name}` });
const array = (items) => ({ type: "array", items });
const object = (properties, required = Object.keys(properties)) => ({ type: "object", additionalProperties: false, required, properties });
await mkdir(new URL("schemas/v1.6.0/", root), { recursive: true });
const common = await read("1.0.0", "common");
common.$id = common.$id.replace("v1.0.0", "v1.6.0");
common.$defs.ArtifactReference.properties.schemaVersion = { type: "string", enum: ["1.0.0", "1.6.0", "1.8.0"] };
await write("common", common);
for (const name of ["canonical-exposure", "treaty-terms", "loss-history", "cat-model-results"]) {
  const schema = await read("1.0.0", name);
  schema.$id = schema.$id.replace("v1.0.0", "v1.6.0");
  schema.properties.schemaVersion.const = "1.6.0";
  const domain = await read("1.5.0", name);
  if (name === "canonical-exposure") {
    schema.$defs.Region.properties.code.pattern = "^DE-[A-Z-]+$";
    schema.$defs.ExposureRecord.properties.lineOfBusiness = string;
    schema.$defs.GnpiLine.properties.lineOfBusiness = string;
    schema.$defs.LineOfBusinessTotal.properties.lineOfBusiness = string;
    Object.assign(schema.$defs, domain.$defs);
    schema.properties.keyAccounts = domain.properties.keyAccounts;
  } else if (name === "treaty-terms") {
    Object.assign(schema.properties, { umr: string, broker: domain.$defs.TreatyTermsBroker, interest: string, perilsWording: string });
    schema.required.push("umr", "broker", "perilsWording");
    schema.$defs.TreatyLayer.properties.depositPremium100Pct = number;
    schema.$defs.TreatyLayer.required.push("depositPremium100Pct");
  } else if (name === "loss-history") {
    Object.assign(schema.properties, {
      indexBasisYear: integer, eventThreshold: number, lossBasis: string,
      yearsWithNoEventAboveThreshold: array(integer),
    });
    schema.required.push("indexBasisYear", "eventThreshold", "lossBasis", "yearsWithNoEventAboveThreshold");
    Object.assign(schema.$defs.LossEvent.properties, {
      grossIncurredNominal: number, grossIncurredIndexed: number,
      indexFactor: number, keyAccountShareIndexed: number,
    });
    schema.$defs.LossEvent.required.push("grossIncurredNominal", "grossIncurredIndexed", "indexFactor", "keyAccountShareIndexed");
  } else {
    Object.assign(schema.properties, { lossPerspective: string, blendWeightVendorA: { type: "number", minimum: 0, maximum: 1 } });
    schema.required.push("lossPerspective", "blendWeightVendorA");
    Object.assign(schema.$defs.ModelRun.properties, domain.$defs.CatModelResultsRunsItem.properties);
    schema.$defs.ModelRun.required = [...new Set([...schema.$defs.ModelRun.required, ...domain.$defs.CatModelResultsRunsItem.required])];
    schema.$defs.PerilLoss.properties.vendorBBasis = string;
    schema.$defs.PerilLoss.required.push("vendorBBasis");
    for (const key of ["probAttachVendorA", "probAttachVendorB", "probExhaustVendorA", "probExhaustVendorB"]) schema.$defs.LayerLossCost.properties[key] = { type: "number", minimum: 0, maximum: 1 };
  }
  await write(name, schema);
}
const hash = { type: "string", pattern: "^[a-f0-9]{64}$" };
const sourceRef = object({ fileName: string, sha256: hash, row: { type: "integer", minimum: 2 } }, ["fileName", "sha256"]);
const row = (columns, numbers, integers = []) => object(Object.fromEntries([
  ...columns.split(",").map((key) => [key, integers.includes(key) ? { type: ["integer", "null"] } : numbers.includes(key) ? nullableNumber : string]),
  ["sourceRef", ref("SourceRef")],
]));
const site = row("site_id,account,site_type,federal_state,region_code,city,postcode,latitude,longitude,geocode_quality,flood_zone_zuers,pd_tiv_eur_m,bi_tiv_eur_m,previous_geocode,note", ["latitude", "longitude", "pd_tiv_eur_m", "bi_tiv_eur_m"]);
const hail = row("site_id,policy_id,district,postcode,glass_type,hail_resistance_class,class_source,glasshouse_area_m2,tiv_eur_m,year_built,new_capacity_2027", ["tiv_eur_m"], ["glasshouse_area_m2", "year_built"]);
const loss = row("record_type,accident_year,event_id,event,date_of_loss,peril,main_regions,gross_incurred_nominal_eur_m,index_factor_to_2027,gross_incurred_2027_indexed_eur_m,of_which_agravis_indexed_eur_m,development_age_months,incurred_cumulative_2027_indexed_eur_m,paid_cumulative_2027_indexed_eur_m,valuation_date,index_basis,note", ["gross_incurred_nominal_eur_m", "index_factor_to_2027", "gross_incurred_2027_indexed_eur_m", "of_which_agravis_indexed_eur_m", "incurred_cumulative_2027_indexed_eur_m", "paid_cumulative_2027_indexed_eur_m"], ["accident_year", "development_age_months"]);
const event = structuredClone(loss), development = structuredClone(loss);
event.properties.record_type = { const: "EVENT", type: "string" };
development.properties.record_type = { const: "DEVELOPMENT", type: "string" };
const defs = {
  SourceRef: sourceRef,
  SourceFile: object({ fileName: string, sha256: hash, contentType: string }),
  SiteGeocode: site, HailResistance: hail, ConfirmedEvent: event, ConfirmedDevelopment: development,
  Recommendation: object({ reference: string, recommendation: string, priority: { type: "string", enum: ["High", "Medium", "Low"] }, dueDate: date }),
  RiskSurvey: object({
    siteId: string, surveyDate: date, reportDate: date, sourceRef: ref("SourceRef"),
    sourceStatus: string, paragraphs: array(string), recommendations: array(ref("Recommendation")),
    acceptance: { const: "subject_to_R1_R2", type: "string" }, reviewStatus: { const: "pending_review", type: "string" },
  }),
  EvidenceIssue: object({
    code: { type: "string", enum: ["survey_subjectivities", "future_dated_survey", "unknown_hail_class", "flood_zone_conflict", "demo_pending_review"] },
    severity: { type: "string", enum: ["info", "warning", "critical"] }, message: string, sourceRef: ref("SourceRef"),
  }, ["code", "severity", "message"]),
};
const properties = {
  schemaName: { type: "string", const: "supporting-evidence" }, schemaVersion: { type: "string", const: "1.6.0" },
  submissionId: string, umr: { type: "string", minLength: 1 }, asOfDate: date,
  usage: { type: "string", const: "demonstration" }, reviewStatus: { type: "string", const: "pending_review" },
  sourceFiles: { ...array(ref("SourceFile")), minItems: 1 },
  siteGeocodes: array(ref("SiteGeocode")),
  lossConfirmation: { anyOf: [object({ events: array(ref("ConfirmedEvent")), development: array(ref("ConfirmedDevelopment")) }), { type: "null" }] },
  hailResistance: array(ref("HailResistance")), riskSurveys: array(ref("RiskSurvey")), issues: array(ref("EvidenceIssue")),
};
const normalized = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://atlas.example/contracts/schemas/v1.6.0/supporting-evidence-intake.schema.json",
  title: "NormalizedSupportingEvidence", ...object(properties), $defs: defs,
};
await write("supporting-evidence-intake", normalized);
const canonical = structuredClone(normalized);
canonical.$id = canonical.$id.replace("-intake.schema", ".schema");
canonical.title = "SupportingEvidence";
delete canonical.properties.schemaName;
delete canonical.properties.submissionId;
Object.assign(canonical.properties, {
  id: { type: "string", pattern: "^supporting-evidence-[a-f0-9]{64}$" },
  docType: { type: "string", const: "SupportingEvidence" },
  partitionKey: string, treatyLineageId: string, treatyId: string, scenarioId: string, underwritingYear: integer,
});
canonical.required = Object.keys(canonical.properties);
await write("supporting-evidence", canonical);
const registry = JSON.parse(await readFile(new URL("versions.json", root), "utf8"));
if (registry.registryVersion.localeCompare("1.6.0", "en", { numeric: true }) < 0) registry.registryVersion = "1.6.0";
for (const name of ["canonical-exposure-intake", "treaty-terms-intake", "loss-history-intake", "cat-model-results-intake"]) delete registry.contracts[name];
for (const name of ["supporting-evidence", "supporting-evidence-intake"]) {
  const file = name === "supporting-evidence-intake" ? name : name.replace(/-intake$/, "");
  registry.contracts[name] ??= { current: "1.6.0", supported: ["1.6.0"], schema: `schemas/v1.6.0/${file}.schema.json` };
}
await writeFile(new URL("versions.json", root), `${JSON.stringify(registry, null, 2)}\n`);
