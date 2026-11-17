import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  assessCompatibility,
  collectReferenceData,
  createReferenceEnvelope,
  createReferenceValidation,
  MAX_ITEM_BYTES,
  MAX_VALIDATION_ERRORS,
  preflightEnvelopes,
  referenceDocumentSha256,
  REPOSITORY_ROOT,
  RETIRED_WESERSTEIN_SEED,
  summarizeReferenceData,
  TreatyReferenceRepository,
} from "./treaty-reference-data.mjs";

const source = {
  id: "shared-global-id",
  docType: "GovernancePolicies",
  partitionKey: "config",
  extensions: { agravis: ["hail", { limit: 123.45 }], nullable: null },
};

function envelope(
  document = source,
  scenarioId = "property-rmv",
  fileName = "seed/85_policies.json",
) {
  return createReferenceEnvelope({
    scenarioId, fileName, bytes: Buffer.from(JSON.stringify(document) + "\n"),
  });
}

type Envelope = Awaited<ReturnType<typeof envelope>>;

function fakeContainer(initial: Envelope[] = []) {
  const stored = new Map(initial.map((item) => [
    JSON.stringify([item.partitionKey, item.id]),
    structuredClone(item),
  ]));
  const read = vi.fn(async (id: string, partitionKey: string) => {
    const resource = stored.get(JSON.stringify([partitionKey, id]));
    if (!resource) throw Object.assign(new Error("not found"), { code: 404 });
    return { resource: { ...structuredClone(resource), _etag: "test", _ts: 1 } };
  });
  const create = vi.fn(async (item: Envelope) => {
    const key = JSON.stringify([item.partitionKey, item.id]);
    if (stored.has(key)) throw Object.assign(new Error("conflict"), { code: 409 });
    stored.set(key, structuredClone(item));
    return { resource: item };
  });
  const replace = vi.fn(async (item: Envelope) => {
    stored.set(JSON.stringify([item.partitionKey, item.id]), structuredClone(item));
  });
  const remove = vi.fn(async (id: string, partitionKey: string) => {
    stored.delete(JSON.stringify([partitionKey, id]));
  });
  const query = vi.fn((query: unknown, options: { partitionKey: string }) => {
    expect(query).toBeDefined(); expect(options.partitionKey).toBeTruthy();
    return { fetchAll: async () => ({ resources: [] as Record<string, unknown>[] }) };
  });
  const container = {
    item: (id: string, partitionKey: string) => ({
      read: () => read(id, partitionKey),
      replace,
      delete: () => remove(id, partitionKey),
    }),
    items: { create, query },
  };
  return { container, stored, read, create, query, replace, remove };
}

async function seedMigrationFixture() {
  const previous = await envelope();
  const current = await envelope({ ...source, extensions: { ...source.extensions, agravis: ["updated"] } });
  const migration = { id: "approved-demo-update", version: "2026.11.1", records: [{
    scenarioId: current.partitionKey, id: current.id, fileName: current.source.fileName,
    fromSourceSha256: previous.source.sha256,
    fromDocumentSha256: referenceDocumentSha256(previous.document),
    toSourceSha256: current.source.sha256,
  }] };
  const fake = fakeContainer([previous]);
  const audits: Record<string, unknown>[] = [];
  const batch = vi.fn(async (operations: [
    { resourceBody: Record<string, unknown> },
    { resourceBody: Envelope },
  ], partitionKey: string) => {
    audits.push(operations[0].resourceBody);
    const updated = operations[1].resourceBody;
    fake.stored.set(JSON.stringify([partitionKey, updated.id]), structuredClone(updated));
    return { code: 200, result: [{ statusCode: 201 }, { statusCode: 200 }] };
  });
  const repository = new TreatyReferenceRepository({
    ...fake.container, items: { ...fake.container.items, batch },
  });
  return { ...fake, previous, current, migration, audits, batch, repository,
    options: { migration, migrationClientId: "import-managed-identity", verify: true } };
}

describe("source-preserving reference catalog", () => {
  it("migrates only approved seeds atomically, retaining the original and skipping repeat runs", async () => {
    const fixture = await seedMigrationFixture();
    const { repository, previous, current, migration, options, batch, audits } = fixture;
    expect((await repository.import([current], options)).scenarios["property-rmv"])
      .toEqual({ created: 0, skipped: 0, verified: 1, migrated: 1 });
    expect(batch).toHaveBeenCalledExactlyOnceWith([
      { operationType: "Create", resourceBody: expect.objectContaining({
        docType: "TreatyReferenceMigration", migrationId: migration.id,
        migrationVersion: migration.version, previous,
        migratedAt: expect.any(String), performedBy: { clientId: options.migrationClientId },
        target: { id: current.id, sourceSha256: current.source.sha256 },
      }) },
      { operationType: "Replace", id: current.id, resourceBody: current, ifMatch: "test" },
    ], current.partitionKey);
    expect((await repository.import([current], options)).scenarios["property-rmv"])
      .toEqual({ created: 0, skipped: 1, verified: 1 });
    expect(audits).toHaveLength(1);
    expect(audits[0].previous).toEqual(previous);
    expect(fixture.replace).not.toHaveBeenCalled();
    expect(fixture.remove).not.toHaveBeenCalled();
    expect(fixture.query).not.toHaveBeenCalled();
  });

  it.each(["source hash", "document", "target hash", "envelope identity"])(
    "rejects an unapproved seed %s before any writes", async change => {
      const fixture = await seedMigrationFixture();
      const { previous, current, migration, repository, options, stored } = fixture;
      const unexpected = structuredClone(previous);
      if (change === "source hash") unexpected.source.sha256 = "f".repeat(64);
      if (change === "document") unexpected.document.extensions.agravis = ["unexpected edit"];
      if (change === "target hash") migration.records[0].toSourceSha256 = "f".repeat(64);
      if (change === "envelope identity") unexpected.docType = "LiveSubmission";
      stored.set(JSON.stringify([previous.partitionKey, previous.id]), unexpected);
      const fresh = await envelope({ ...source, id: "new-reference" });
      await expect(repository.import([fresh, current], options)).rejects.toThrow("Immutable reference conflict");
      expect(fixture.create).not.toHaveBeenCalled();
      expect(fixture.batch).not.toHaveBeenCalled();
    },
  );

  it("requires a migration identity and ETag, and surfaces atomic write failures", async () => {
    const fixture = await seedMigrationFixture();
    const { repository, current, options, previous } = fixture;
    await expect(repository.import([current], { migration: fixture.migration }))
      .rejects.toThrow("identity client id");
    fixture.read.mockResolvedValueOnce({ resource: { ...previous, _etag: "", _ts: 1 } });
    await expect(repository.import([current], options)).rejects.toThrow("Missing concurrency token");
    expect(fixture.batch).not.toHaveBeenCalled();
    fixture.batch.mockResolvedValueOnce({ code: 207, result: [{ statusCode: 424 }, { statusCode: 412 }] });
    await expect(repository.import([current], options)).rejects.toThrow("Atomic seed migration failed");
    expect(await repository.readById(current.partitionKey, current.id)).toMatchObject(previous);
    expect(fixture.audits).toHaveLength(0);
  });

  it("ties every allowlisted migration target to the checked-in canonical catalog", async () => {
    const migration = JSON.parse(await readFile(join(REPOSITORY_ROOT, "appsettings", "reference-seed-migrations.v2026.11.json"), "utf8"));
    const current = (await collectReferenceData()).envelopes;
    for (const record of migration.records) {
      expect(current.find(item => item.partitionKey === record.scenarioId && item.id === record.id)?.source)
        .toEqual({ fileName: record.fileName, sha256: record.toSourceSha256 });
    }
  });

  it("plans and refreshes only the complete canonical demo, idempotently and with ETags", async () => {
    const current = (await collectReferenceData({ scenarios: ["agri-nordmarsch"] })).envelopes;
    const prior = structuredClone(current);
    prior[0].source.sha256 = "f".repeat(64);
    const other = await envelope();
    const fake = fakeContainer([...prior, other]);
    const repository = new TreatyReferenceRepository(fake.container);
    expect((await repository.refreshDemo(current, { dryRun: true })).counts).toMatchObject({ updated: 1, skipped: 20 });
    expect(fake.replace).not.toHaveBeenCalled();
    expect((await repository.refreshDemo(current, { verify: true })).counts).toMatchObject({ updated: 1, skipped: 20, verified: 21 });
    expect(fake.replace).toHaveBeenCalledWith(current[0], { accessCondition: { type: "IfMatch", condition: "test" } });
    expect((await repository.refreshDemo(current)).counts).toMatchObject({ updated: 0, skipped: 21 });
    expect(await repository.readById("property-rmv", other.id)).toMatchObject(other);
    await expect(repository.refreshDemo(current.slice(1))).rejects.toThrow("complete, unchanged canonical");
  });

  it("refuses foreign records before writes and retires only exact, proven demo records", async () => {
    const current = (await collectReferenceData({ scenarios: ["agri-nordmarsch"] })).envelopes;
    const request = current.find(item => item.document.docType === "ExposureReconstructionRequest")!.document;
    const retired = { id: "retired-request", partitionKey: request.partitionKey, docType: "ExposureReconstructionRequest",
      submissionId: RETIRED_WESERSTEIN_SEED, treatyId: request.treatyId, correlationId: request.correlationId, _etag: "retired-etag" };
    const fake = fakeContainer(current);
    fake.query.mockImplementation((_query, options) => ({
      fetchAll: async () => ({ resources: options.partitionKey === retired.partitionKey ? [retired] : [] }),
    }));
    await new TreatyReferenceRepository(fake.container).refreshDemo(current);
    expect(fake.remove).toHaveBeenCalledExactlyOnceWith(retired.id, retired.partitionKey);
    const unsafe = fakeContainer(current);
    unsafe.query.mockImplementation((_query, options) => ({
      fetchAll: async () => ({ resources: options.partitionKey === retired.partitionKey ? [{ ...retired, submissionId: "SUB-LIVE" }] : [] }),
    }));
    await expect(new TreatyReferenceRepository(unsafe.container).refreshDemo(current)).rejects.toThrow("Cannot prove");
    expect(unsafe.remove).not.toHaveBeenCalled();
    expect(unsafe.create).not.toHaveBeenCalled();
    const foreign = fakeContainer([{ ...current[0], docType: "LiveSubmission" }, ...current.slice(1)]);
    await expect(new TreatyReferenceRepository(foreign.container).refreshDemo(current)).rejects.toThrow("non-seed");
    expect(foreign.replace).not.toHaveBeenCalled();
    fake.replace.mockRejectedValueOnce(Object.assign(new Error("concurrent update"), { code: 412 }));
    fake.stored.set(JSON.stringify([current[0].partitionKey, current[0].id]), { ...current[0], source: { ...current[0].source, sha256: "f".repeat(64) } });
    await expect(new TreatyReferenceRepository(fake.container).refreshDemo(current)).rejects.toThrow("concurrent update");
  });
  it("collects only seed inputs, reports lineage and compatibility without changing sources", async () => {
    const collection = await collectReferenceData();
    expect(collection.envelopes).toHaveLength(63);
    expect(collection.duplicates).toBe(0);
    for (const item of collection.envelopes) {
      expect(item.source.fileName).not.toMatch(/expected|golden|\.jsonl|\.docx|\.zip/i);
      expect(item.document.docType).not.toBe("TestExpectations");
      const bytes = await readFile(join(REPOSITORY_ROOT, ...item.source.fileName.split("/")));
      expect(item.source.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
      expect(item.document).toEqual(JSON.parse(bytes.toString("utf8")));
    }
    const report = summarizeReferenceData(collection);
    expect(report.scenarios["property-rmv"].items).toBe(21);
    expect(report.scenarios["agri-agravis"].items).toBe(21);
    expect(report.scenarios["agri-nordmarsch"].items).toBe(21);
    expect(report.scenarios["agri-nordmarsch"].lineageIds).toEqual(["WSV-AGRI-CAT-XOL"]);
    expect(report.scenarios["agri-nordmarsch"].validation).toEqual({ compatible: 21, incompatible: 0, unregistered: 0 });
    expect(report.scenarios["property-rmv"].lineageIds).toContain("RMV-PROPCAT-XOL");
    expect(report.scenarios["agri-agravis"].lineageIds).toContain("RMV-AGRI-CAT-XOL");
    expect(report.scenarios["agri-agravis"].validation).toEqual({ compatible: 21, incompatible: 0, unregistered: 0 });
    expect(report.scenarios["property-rmv"].validation).toEqual({ compatible: 21, incompatible: 0, unregistered: 0 });
    expect(Object.keys(report.scenarios["property-rmv"].sources)).toHaveLength(4);
  });

  it.each([{ args: [] }, { args: ["--migrate-seeds"] }])("executes dry-run $args with no endpoint or Cosmos calls, even with --verify", ({ args }) => {
    const output = execFileSync(process.execPath, [
      join(REPOSITORY_ROOT, "scripts", "import-treaty-reference-data.mjs"),
      "--dry-run", "--verify", ...args,
    ], { cwd: REPOSITORY_ROOT, env: { ...process.env, COSMOS_ENDPOINT: "" }, encoding: "utf8" });
    const report = JSON.parse(output);
    expect(report.mode).toBe("dry-run (no Cosmos calls)");
    expect(report.totalItems).toBe(63);
    expect(report.scenarios["agri-agravis"].validation.compatible).toBe(21);
  }, 15_000);

  it("excludes renamed expectations, outputs, replay events, scripts and archives before import", async () => {
    const files = {
      "00_input.json": source,
      "01_renamed_fixture.json": { docType: "TestExpectations" },
      "02_renamed_fixture.json": { docType: "TechnicalPricingResult" },
      "03_golden.json": source,
      "04_expected_findings.json": source,
      "05_output.json": source,
      "87_events.jsonl": source,
      "88_script.mjs": source,
      "89_too_late.json": source,
      "90_expected.json": source,
      "terms.docx": source,
      "seed.zip": source,
    };
    const readSource = vi.fn(async (path: string) => {
      const name = path.split(/[\\/]/).at(-1)! as keyof typeof files;
      return Buffer.from(JSON.stringify(files[name]));
    });
    const collection = await collectReferenceData({
      scenarios: ["agri-agravis"],
      fileSystem: {
        readdir: async () => Object.keys(files).map((name) => ({ name, isFile: () => true })),
        readFile: readSource,
      },
    });
    expect(collection.envelopes).toHaveLength(1);
    expect(collection.envelopes[0].document).toEqual(source);
    expect(collection.report.totalItems).toBe(1);
    expect(readSource).toHaveBeenCalledTimes(3);
  });

  it("preserves complete payload and hashes exact bytes including LF", async () => {
    const bytes = Buffer.from(JSON.stringify(source, null, 2) + "\n");
    const item = await createReferenceEnvelope({
      scenarioId: "agri-agravis", fileName: "85_policies.json", bytes,
    });
    expect(JSON.parse(JSON.stringify(item)).document).toEqual(source);
    expect(item.source.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(item.source.sha256).not.toBe(createHash("sha256").update(bytes.subarray(0, -1)).digest("hex"));
    expect(Object.isFrozen(item.document.extensions)).toBe(true);
    expect(item.document.partitionKey).toBe("config");
    expect(item.partitionKey).toBe("agri-agravis");
    expect(item.validation.status).toBe("incompatible");
  });

  it("isolates conflicting global ids across the two scenarios", async () => {
    const original = await envelope();
    const agravis = await envelope({ ...source, extensions: { ...source.extensions, agravis: ["drought"] } }, "agri-agravis");
    const fake = fakeContainer();
    const repository = new TreatyReferenceRepository(fake.container);
    await repository.import([original, agravis], { verify: true });
    expect(fake.stored.size).toBe(2);
    expect((await repository.readById("property-rmv", source.id))?.partitionKey).toBe("property-rmv");
    expect((await repository.readById("agri-agravis", source.id))?.partitionKey).toBe("agri-agravis");
    expect((await repository.readById("agri-agravis", source.id))?.document).not.toEqual(original.document);
    await expect(repository.readById("", source.id)).rejects.toThrow("scenario");
  });

  it("deduplicates byte-identical sources and rejects conflicting ids before any I/O", async () => {
    const a = await envelope();
    const duplicate = await envelope(source, "property-rmv", "other/85_policies.json");
    expect(preflightEnvelopes([a, duplicate])).toEqual({ envelopes: [a], duplicates: 1 });
    const changed = await envelope({ ...source, partitionKey: "changed" });
    const fake = fakeContainer();
    await expect(new TreatyReferenceRepository(fake.container).import([a, changed]))
      .rejects.toThrow("Conflicting source id");
    expect(fake.read).not.toHaveBeenCalled();
    expect(fake.create).not.toHaveBeenCalled();
  });

  it("is create-only and idempotent and verifies every stored payload and hash", async () => {
    const item = await envelope();
    const fake = fakeContainer();
    const repository = new TreatyReferenceRepository(fake.container);
    expect((await repository.import([item], { verify: true })).scenarios["property-rmv"])
      .toEqual({ created: 1, skipped: 0, verified: 1 });
    expect((await repository.import([item], { verify: true })).scenarios["property-rmv"])
      .toEqual({ created: 0, skipped: 1, verified: 1 });
    expect(fake.create).toHaveBeenCalledTimes(1);
    const changedHash = { ...item, source: { ...item.source, sha256: "f".repeat(64) } };
    await expect(repository.import([changedHash])).rejects.toThrow("Immutable reference conflict");
    expect(fake.create).toHaveBeenCalledTimes(1);
  });

  it("adds versioned validation records without replacing historical source envelopes", async () => {
    const collection = await collectReferenceData({ scenarios: ["agri-agravis"] });
    const current = collection.envelopes.find((item) => item.document.docType === "TreatyLineage")!;
    const historical = {
      ...current,
      validation: { status: "incompatible", errors: [{ instancePath: "/cedent/division", message: "Old contract" }] },
    };
    const fake = fakeContainer([historical]);
    const repository = new TreatyReferenceRepository(fake.container);
    const report = await createReferenceValidation(current);
    const registry = JSON.parse(await readFile(join(REPOSITORY_ROOT, "contracts", "versions.json"), "utf8"));
    expect(report.contractRegistryVersion).toBe(registry.registryVersion);
    expect(report.validation).toEqual({ status: "compatible", errors: [] });
    expect(report.sourceRef).toEqual({ id: current.id, sha256: current.source.sha256 });
    expect((await repository.revalidate([current], { verify: true })).scenarios["agri-agravis"])
      .toEqual({ created: 1, skipped: 0, verified: 1 });
    expect((await repository.revalidate([current], { verify: true })).scenarios["agri-agravis"])
      .toEqual({ created: 0, skipped: 1, verified: 1 });
    expect(fake.stored.get(JSON.stringify([current.partitionKey, current.id]))).toEqual(historical);
    expect(fake.stored.get(JSON.stringify([report.partitionKey, report.id]))).toEqual(report);
    expect(fake.create).toHaveBeenCalledOnce();
  });

  it("preflights immutable sources before writing any new validation records", async () => {
    const { envelopes } = await collectReferenceData({ scenarios: ["agri-agravis"] });
    const [first, second] = envelopes;
    const corrupted = { ...second, source: { ...second.source, sha256: "f".repeat(64) } };
    const fake = fakeContainer([first, corrupted]);
    await expect(new TreatyReferenceRepository(fake.container).revalidate([first, second]))
      .rejects.toThrow("Immutable source conflict");
    expect(fake.create).not.toHaveBeenCalled();
    await expect(new TreatyReferenceRepository(fakeContainer().container).revalidate([first]))
      .rejects.toThrow("Missing original source");
    await expect(createReferenceValidation(await envelope())).rejects.toThrow("Canonical validation failed");
  });

  it("preflights all live conflicts before creating any missing item", async () => {
    const missing = await envelope();
    const existing = await envelope({ ...source, id: "existing" });
    const fake = fakeContainer([existing]);
    const changed = { ...existing, source: { ...existing.source, fileName: "changed.json" } };
    await expect(new TreatyReferenceRepository(fake.container).import([missing, changed]))
      .rejects.toThrow("Immutable reference conflict");
    expect(fake.read).toHaveBeenCalledTimes(2);
    expect(fake.create).not.toHaveBeenCalled();
  });

  it("handles 409 races only when the complete envelope matches", async () => {
    const item = await envelope();
    const fake = fakeContainer();
    fake.create.mockImplementationOnce(async (value) => {
      fake.stored.set(JSON.stringify([value.partitionKey, value.id]), structuredClone(value));
      throw Object.assign(new Error("race"), { code: 409 });
    });
    const repository = new TreatyReferenceRepository(fake.container);
    expect((await repository.import([item])).scenarios["property-rmv"].skipped).toBe(1);
    const mismatch = fakeContainer();
    mismatch.create.mockImplementationOnce(async (value) => {
      mismatch.stored.set(JSON.stringify([value.partitionKey, value.id]), {
        ...value, document: { ...value.document, partitionKey: "changed" },
      });
      throw Object.assign(new Error("race"), { code: 409 });
    });
    await expect(new TreatyReferenceRepository(mismatch.container).import([item]))
      .rejects.toThrow("Immutable reference conflict");
  });

  it("does not hide authorization, throttling or network failures", async () => {
    const item = await envelope();
    for (const code of [403, 429, 500]) {
      const fake = fakeContainer();
      fake.read.mockRejectedValueOnce(Object.assign(new Error("read failure"), { code }));
      await expect(new TreatyReferenceRepository(fake.container).import([item]))
        .rejects.toThrow("read failure");
      expect(fake.create).not.toHaveBeenCalled();
    }
    const fake = fakeContainer();
    fake.create.mockRejectedValueOnce(Object.assign(new Error("write failure"), { code: 403 }));
    await expect(new TreatyReferenceRepository(fake.container).import([item]))
      .rejects.toThrow("write failure");
  });

  it("detects read-back payload corruption", async () => {
    const item = await envelope();
    const fake = fakeContainer();
    fake.create.mockImplementationOnce(async (value) => {
      fake.stored.set(JSON.stringify([value.partitionKey, value.id]), {
        ...value, source: { ...value.source, sha256: "0".repeat(64) },
      });
      return { resource: value };
    });
    await expect(new TreatyReferenceRepository(fake.container).import([item], { verify: true }))
      .rejects.toThrow("Immutable reference conflict");
  });

  it("parameterizes original partition/docType and scopes the SDK query to scenario", async () => {
    const fake = fakeContainer();
    await new TreatyReferenceRepository(fake.container)
      .findByOriginalPartition("agri-agravis", "config", "AgentConfig");
    expect(fake.query).toHaveBeenCalledWith({
      query: expect.stringContaining("c.document.partitionKey = @originalPartition"),
      parameters: [
        { name: "@scenario", value: "agri-agravis" },
        { name: "@envelopeType", value: "TreatyReferenceData" },
        { name: "@originalPartition", value: "config" },
        { name: "@sourceType", value: "AgentConfig" },
      ],
    }, { partitionKey: "agri-agravis" });
    await expect(new TreatyReferenceRepository(fake.container)
      .findByOriginalPartition("property-rmv", "config", "")).rejects.toThrow("sourceDocType");
  });

  it("reports exact bounded AJV diagnostics, without stripping extensions or aliasing docTypes", async () => {
    const collection = await collectReferenceData({ scenarios: ["property-rmv"] });
    const valid = collection.envelopes.find((item) => item.document.docType === "TreatyLineage")!;
    expect(valid.validation.status).toBe("compatible");
    const extended = { ...valid.document, unsupportedAgravisField: "preserve me" };
    const assessment = await assessCompatibility(extended);
    expect(assessment.status).toBe("incompatible");
    expect(assessment.errors).toContainEqual({
      instancePath: "", schemaPath: "#/additionalProperties", keyword: "additionalProperties",
      params: { additionalProperty: "unsupportedAgravisField" },
      message: "must NOT have additional properties",
    });
    const many = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`extension${i}`, i]));
    expect((await assessCompatibility({ ...extended, ...many })).errors).toHaveLength(MAX_VALIDATION_ERRORS);
    expect((await assessCompatibility({ ...extended, docType: "TreatyLineageUnknown" })).status)
      .toBe("unregistered");
    expect(extended.unsupportedAgravisField).toBe("preserve me");
  });

  it("rejects malformed, oversized and missing source metadata", async () => {
    const make = (bytes: Buffer) => createReferenceEnvelope({
      scenarioId: "property-rmv", fileName: "00_input.json", bytes,
    });
    await expect(make(Buffer.from("{"))).rejects.toThrow("Invalid source JSON");
    await expect(make(Buffer.from([0xff]))).rejects.toThrow("Invalid source JSON");
    await expect(make(Buffer.alloc(MAX_ITEM_BYTES + 1))).rejects.toThrow("Source too large");
    await expect(make(Buffer.from("[]"))).rejects.toThrow("JSON object");
    for (const field of ["id", "docType", "partitionKey"]) {
      await expect(make(Buffer.from(JSON.stringify({ ...source, [field]: "" }))))
        .rejects.toThrow(`Source ${field}`);
    }
    await expect(envelope({ ...source, id: "bad/id" })).rejects.toThrow("Invalid Cosmos source id");
    await expect(createReferenceEnvelope({
      scenarioId: "property-rmv", fileName: "", bytes: Buffer.from(JSON.stringify(source)),
    })).rejects.toThrow("Source fileName");
    const item = await envelope();
    expect(() => preflightEnvelopes([{ ...item, source: { ...item.source, sha256: "bad" } }]))
      .toThrow("Invalid source sha256");
    await expect(envelope(source, "unknown")).rejects.toThrow("Unknown scenario");
  });
});
