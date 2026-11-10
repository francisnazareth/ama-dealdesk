import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repository = path.dirname(root);
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const registry = read(path.join(root, "versions.json"));
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
for (const version of readdirSync(path.join(root, "schemas"))) {
  for (const file of readdirSync(path.join(root, "schemas", version))) {
    if (file.endsWith(".schema.json")) ajv.addSchema(read(path.join(root, "schemas", version, file)));
  }
}
const registered = new Map<string, { name: string; id: string }>();
for (const [name, entry] of Object.entries<{ schema: string }>(registry.contracts)) {
  const schema = read(path.join(root, entry.schema));
  if (schema.properties?.docType?.const) {
    expect(registered.has(schema.properties.docType.const)).toBe(false);
    registered.set(schema.properties.docType.const, { name, id: schema.$id });
  }
}
const directories = [
  path.join("sample-documents", "agravis", "agravis-seed-data"),
  "exposure-reconstruction-data-seed", "technical-pricing-seed",
  "terms-drafting-seed", "model-governance-seed",
];
const inputs = directories.flatMap((directory, group) =>
  readdirSync(path.join(repository, directory))
    .filter((name) => name.endsWith(".json") && !/^(90|95|97|99)_/.test(name))
    .map((file) => ({
      label: `${directory}\\${file}`, group, file,
      payload: read(path.join(repository, directory, file)),
    })),
);
const agravis = (file: string) => structuredClone(
  inputs.find((entry) => entry.group === 0 && entry.file === file)!.payload,
);
function validate(payload: Record<string, unknown>) {
  const contract = registered.get(payload.docType as string);
  expect(contract, `unregistered docType ${payload.docType}`).toBeDefined();
  return ajv.getSchema(contract!.id)!;
}

describe("v1.5.0 registry-selected, unchanged seed inputs", () => {
  it("covers exactly 21 AGRAVIS and 21 property reference inputs, not golden outputs or streams", () => {
    expect(inputs.filter((entry) => entry.group === 0)).toHaveLength(21);
    expect(inputs.filter((entry) => entry.group !== 0)).toHaveLength(21);
    expect(registry.registryVersion).toBe("1.8.0");
  });

  it.each(inputs)("accepts $label without source normalization", ({ payload }) => {
    const validator = validate(payload);
    const before = JSON.stringify(payload);
    expect(validator(payload), JSON.stringify(validator.errors)).toBe(true);
    expect(JSON.stringify(payload)).toBe(before);
  });

  it.each(inputs)("rejects unknown root fields in $label", ({ payload }) => {
    expect(validate(payload)({ ...payload, undocumentedAgrMetadata: true })).toBe(false);
  });

  it.each(inputs)("keeps shared required fields in $label", ({ payload }) => {
    const validator = validate(payload);
    for (const name of ["id", "docType", "partitionKey", "schemaVersion"]) {
      const invalid = structuredClone(payload);
      delete invalid[name];
      expect(validator(invalid), `missing ${name}`).toBe(false);
    }
    expect(validator({ ...payload, schemaVersion: "9.0.0" })).toBe(false);
  });

  const legacyExamples = ["v1.1.0", "v1.2.0", "v1.3.0"].flatMap((version) =>
    readdirSync(path.join(root, "examples", version))
      .filter((name) => name.endsWith(".json"))
      .map((name) => ({ label: `${version}\\${name}`, payload: read(path.join(root, "examples", version, name)) }))
      .filter(({ payload }) => registered.has(payload.docType)),
  );
  it.each(legacyExamples)("preserves the valid historical example $label", ({ payload }) => {
    const validator = validate(payload);
    expect(validator(payload), JSON.stringify(validator.errors)).toBe(true);
  });

  it("keeps the normalized intake request separate from the domain document request", () => {
    expect(registry.contracts["exposure-reconstruction-request"].schema).toBe(
      "schemas/v1.0.0/exposure-reconstruction-request.schema.json",
    );
    expect(registered.get("ExposureReconstructionRequest")?.name).toBe(
      "exposure-reconstruction-document-request",
    );
  });

  it("retains indexed-only prior losses without fabricating a nominal amount", () => {
    const payload = agravis("13_prior_2026_loss_history_at_renewal.json");
    expect(payload.events.every((event: Record<string, unknown>) => !("grossIncurredNominal" in event))).toBe(true);
    const validator = validate(payload);
    expect(validator(payload)).toBe(true);
    delete payload.events[0].grossIncurredIndexed;
    expect(validator(payload)).toBe(false);
  });

  it("does not retrofit AGR metadata into published older contracts", () => {
    for (const [file, version, name] of [
      ["20_current_2027_exposure_from_intake.json", "v1.1.0", "canonical-exposure"],
      ["22_current_2027_cat_model_results_from_intake.json", "v1.1.0", "cat-model-results"],
      ["23_current_2027_loss_history_from_intake.json", "v1.1.0", "loss-history"],
      ["50_technical_pricing_request.json", "v1.2.0", "technical-pricing-request"],
      ["70_terms_drafting_request.json", "v1.3.0", "terms-drafting-request"],
    ]) {
      expect(ajv.getSchema(`https://atlas.example/contracts/schemas/${version}/${name}.schema.json`)!(agravis(file))).toBe(false);
    }
  });

  it("keeps every new object boundary closed and every array item constrained", () => {
    for (const file of readdirSync(path.join(root, "schemas", "v1.5.0"))) {
      const schema = read(path.join(root, "schemas", "v1.5.0", file));
      const visit = (value: unknown) => {
        if (!value || typeof value !== "object") return;
        if (Array.isArray(value)) return value.forEach(visit);
        const node = value as Record<string, unknown>;
        expect(node.additionalProperties, file).not.toBe(true);
        if (node.type === "object") {
          expect(
            node.additionalProperties === false || node.unevaluatedProperties === false ||
            (typeof node.additionalProperties === "object" && node.additionalProperties !== null),
            file,
          ).toBe(true);
        }
        if (node.items && typeof node.items === "object") {
          expect(Object.keys(node.items).length, file).toBeGreaterThan(0);
        }
        Object.values(node).forEach(visit);
      };
      visit(schema);
    }
  });
});

describe("strict AgentConfig discrimination", () => {
  const configs = inputs.filter(({ payload }) => payload.docType === "AgentConfig");
  it.each(configs)("requires the full variant for $label", ({ payload }) => {
    const required: Record<string, string[]> = {
      "exposure-reconstruction": ["thresholds", "levelsCompared", "baseline", "indexing", "allowedActions", "mustEscalate", "neverDo"],
      "technical-pricing": ["autonomyMeaning", "engine", "llm", "preconditions", "mustFlag", "neverDo"],
      "terms-drafting": ["autonomyMeaning", "llm", "preconditions", "document", "releaseGate"],
      "model-governance": ["autonomyMeaning", "mode", "llm", "portfolioMonitoring", "neverDo"],
    };
    const validator = validate(payload);
    for (const name of required[payload.agentName]) {
      const invalid = structuredClone(payload);
      delete invalid[name];
      expect(validator(invalid), `${payload.agentName} missing ${name}`).toBe(false);
    }
    expect(validator({ ...payload, agentName: "unregistered-agent" })).toBe(false);
    expect(validator({ ...payload, autonomyLevel: "L0" })).toBe(false);
    for (const other of configs.filter((entry) => entry.payload.agentName !== payload.agentName)) {
      expect(validator({ ...payload, agentName: other.payload.agentName })).toBe(false);
    }
  });
  it("rejects cross-variant fields, even when valid on another variant", () => {
    const payload = agravis("80_terms_drafting_agent_config.json");
    payload.engine = agravis("60_pricing_agent_config.json").engine;
    expect(validate(payload)(payload)).toBe(false);
  });
});

type Mutation = [file: string, field: string, value: unknown];
const negatives: Mutation[] = [
  ["00_treaty_lineage.json", "cedent.division", 42],
  ["10_prior_2026_bound_treaty_terms.json", "cedent.division", ""],
  ["20_current_2027_exposure_from_intake.json", "records.0.lineOfBusinessLabel", false],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.unknown", true],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.accountId", "not-an-account"],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.tivTotal", -1],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.locationCount", 1.5],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.priorPeriodTivTotal", "4950000000"],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.priorLocationCount", -1],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.ungeocodedLocations", "38"],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.biTivAllSites", -1],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.byRegion.0.regionCode", "Lower Saxony"],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.byRegion.0.tivTotal", -1],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.topSites.0.pdTiv", -1],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.topSites.0.biTiv", "180m"],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.topSites.0.floodZone", "ZUERS 9"],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.topSites.0.geocodeQuality", "made-up"],
  ["20_current_2027_exposure_from_intake.json", "keyAccounts.0.topSites.0.note", 123],
  ["20_current_2027_exposure_from_intake.json", "totals.biTivIncluded", -1],
  ["20_current_2027_exposure_from_intake.json", "dataQuality.issues.0.unknown", true],
  ["20_current_2027_exposure_from_intake.json", "dataQuality.issues.0.severity", "catastrophic"],
  ["22_current_2027_cat_model_results_from_intake.json", "runs.1.businessInterruptionModelled", "false"],
  ["22_current_2027_cat_model_results_from_intake.json", "runs.1.stochasticCatalogueYears", 0],
  ["22_current_2027_cat_model_results_from_intake.json", "runs.1.locationsDropped", -1],
  ["22_current_2027_cat_model_results_from_intake.json", "runs.1.tivDropped", -1],
  ["22_current_2027_cat_model_results_from_intake.json", "runs.1.biTivExcluded", "1450000000"],
  ["22_current_2027_cat_model_results_from_intake.json", "runs.1.droppedNote", []],
  ["23_current_2027_loss_history_from_intake.json", "events.0.grossIncurredNominal", -1],
  ["13_prior_2026_loss_history_at_renewal.json", "events.0.grossIncurredIndexed", -1],
  ["23_current_2027_loss_history_from_intake.json", "events.0.keyAccountShareIndexed", { "KA-AGRAVIS": -1 }],
  ["23_current_2027_loss_history_from_intake.json", "events.0.keyAccountShareIndexed", { "KA-AGRAVIS": "2m" }],
  ["23_current_2027_loss_history_from_intake.json", "events.0.keyAccountShareIndexed", { arbitrary: 1 }],
  ["21_current_2027_treaty_terms_from_slip.json", "programmeName", []],
  ["21_current_2027_treaty_terms_from_slip.json", "interest", false],
  ["21_current_2027_treaty_terms_from_slip.json", "gnpiPriorActual", -1],
  ["21_current_2027_treaty_terms_from_slip.json", "minimumAndDepositPct", 1.01],
  ["21_current_2027_treaty_terms_from_slip.json", "claimsAgreementThreshold", -1],
  ["21_current_2027_treaty_terms_from_slip.json", "brokeragePct", -0.1],
  ["50_technical_pricing_request.json", "adjustmentsFromExposureReconstruction.vendorBTivGrossUp.basis", {}],
  ["50_technical_pricing_request.json", "adjustmentsFromExposureReconstruction.vendorBBiGrossUp.modelledTiv", 0],
  ["50_technical_pricing_request.json", "adjustmentsFromExposureReconstruction.vendorBBiGrossUp.biTivExcluded", -1],
  ["50_technical_pricing_request.json", "adjustmentsFromExposureReconstruction.vendorBBiGrossUp.apply", "true"],
  ["50_technical_pricing_request.json", "adjustmentsFromExposureReconstruction.vendorBBiGrossUp.unknown", true],
  ["50_technical_pricing_request.json", "adjustmentsFromExposureReconstruction.lossHistoryBackfills.0.event", []],
  ["50_technical_pricing_request.json", "exposureSummary.keyAccount.shareOfTiv", 1.1],
  ["51_pricing_assumptions.json", "loadings.minimumRateOnLine", -0.01],
  ["51_pricing_assumptions.json", "changeLog.0", {}],
  ["40_agent_config.json", "thresholds.keyAccountDeltaPct", -0.1],
  ["40_agent_config.json", "thresholds.keyAccountShareOfTivMax", 1.1],
  ["40_agent_config.json", "thresholds.unknown", true],
  ["40_agent_config.json", "changeLog.0", 1],
  ["60_pricing_agent_config.json", "engine.changeLog", "not-an-array"],
  ["60_pricing_agent_config.json", "engine.unknown", true],
  ["70_terms_drafting_request.json", "draftCreatedAt", "2026-99-99"],
  ["72_drafting_rules.json", "changeLog.0", 1],
  ["85_governance_policies.json", "policies.0.unknown", true],
  ["85_governance_policies.json", "policies.0.severity", "GREEN"],
  ["85_governance_policies.json", "policies.0.threshold", 1.1],
  ["85_governance_policies.json", "severityToStatus.RED", "OK"],
  ["86_approved_register.json", "llmDeployments.0.approvedFrom", "not-a-date"],
  ["86_approved_register.json", "catModels.0.retiredFrom", "tomorrow"],
  ["86_approved_register.json", "users.0.roles.0", "Superuser"],
  ["86_approved_register.json", "agentVersions.0.version", "latest"],
  ["86_approved_register.json", "agentVersions.0.autonomyLevel", "L99"],
  ["86_approved_register.json", "rulesetsAndAssumptions.0.kind", "UnknownRules"],
  ["86_approved_register.json", "changeLog.0", false],
  ["88_governance_agent_config.json", "mode.unknown", true],
  ["88_governance_agent_config.json", "portfolioMonitoring.0.alertAbove", 2],
  ["88_governance_agent_config.json", "portfolioMonitoring.3.alertAbove", 1.5],
  ["88_governance_agent_config.json", "llm.promptVersion", "not-part-of-this-variant"],
];
describe("typed AGRAVIS metadata rejects invalid values", () => {
  it.each(negatives)("rejects %s at %s", (file, field, value) => {
    const payload = agravis(file);
    const keys = field.split(".");
    let target = payload;
    for (const key of keys.slice(0, -1)) target = target[key];
    target[keys.at(-1)!] = value;
    const validator = validate(payload);
    expect(validator(payload), `${field}: ${JSON.stringify(validator.errors)}`).toBe(false);
  });

  it("generates valid strict TypeScript models", () => {
    const directory = path.join(root, "generated", "typescript", "v1_5_0");
    const files = readdirSync(directory).filter((file) => file.endsWith(".ts"))
      .map((file) => path.join(directory, file));
    const program = ts.createProgram(files, {
      noEmit: true, strict: true, skipLibCheck: true, types: [],
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
    });
    const diagnostics = ts.getPreEmitDiagnostics(program);
    expect(diagnostics.map((diagnostic) =>
      ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    )).toEqual([]);
  });
});
