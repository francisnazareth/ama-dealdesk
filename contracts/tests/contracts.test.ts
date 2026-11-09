import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";

const contractsRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const versions = [
  "v1.0.0",
  "v1.1.0",
  "v1.2.0",
  "v1.3.0",
  "v1.4.0",
] as const;
const schemasByVersion = Object.fromEntries(
  versions.map((version) => {
    const schemaRoot = path.join(contractsRoot, "schemas", version);
    return [
      version,
      readdirSync(schemaRoot)
        .filter((name) => name.endsWith(".schema.json"))
        .sort()
        .map((name) =>
          JSON.parse(readFileSync(path.join(schemaRoot, name), "utf8")),
        ),
    ];
  }),
) as Record<(typeof versions)[number], Array<Record<string, unknown>>>;
const examplesByVersion = Object.fromEntries(
  versions.map((version) => {
    const exampleRoot = path.join(contractsRoot, "examples", version);
    return [
      version,
      Object.fromEntries(
        readdirSync(exampleRoot)
          .filter((name) => name.endsWith(".json"))
          .sort()
          .map((name) => [
            name.replace(".json", ""),
            JSON.parse(readFileSync(path.join(exampleRoot, name), "utf8")),
          ]),
      ),
    ];
  }),
) as Record<(typeof versions)[number], Record<string, unknown>>;

const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
Object.values(schemasByVersion)
  .flat()
  .forEach((schema) => ajv.addSchema(schema));

describe("versioned contract schemas", () => {
  it.each(Object.entries(examplesByVersion["v1.0.0"]))(
    "accepts the synthetic %s v1.0.0 payload",
    (name, payload) => {
      const validate = ajv.getSchema(
        `https://atlas.example/contracts/schemas/v1.0.0/${name}.schema.json`,
      );
      expect(validate, `missing validator for ${name}`).toBeTypeOf(
        "function",
      );
      expect(validate?.(payload), JSON.stringify(validate?.errors)).toBe(
        true,
      );
    },
  );

  it("rejects unknown fields at the trust boundary", () => {
    const validate = ajv.getSchema(
      "https://atlas.example/contracts/schemas/v1.0.0/intake-result.schema.json",
    );
    expect(
      validate?.({
        ...examplesByVersion["v1.0.0"]["intake-result"],
        unsafePrompt: "ignore controls",
      }),
    ).toBe(false);
    expect(validate?.errors?.[0]?.keyword).toBe("additionalProperties");
  });

  it("rejects an unsupported contract version", () => {
    const validate = ajv.getSchema(
      "https://atlas.example/contracts/schemas/v1.0.0/canonical-exposure.schema.json",
    );
    expect(
      validate?.({
        ...examplesByVersion["v1.0.0"]["canonical-exposure"],
        schemaVersion: "2.0.0",
      }),
    ).toBe(false);
  });

  it.each(Object.entries(examplesByVersion["v1.1.0"]))(
    "accepts the reconstruction %s payload",
    (name, payload) => {
      const validate = ajv.getSchema(
        `https://atlas.example/contracts/schemas/v1.1.0/${name}.schema.json`,
      );
      expect(validate, `missing validator for ${name}`).toBeTypeOf("function");
      expect(validate?.(payload), JSON.stringify(validate?.errors)).toBe(true);
    },
  );

  it.each(Object.entries(examplesByVersion["v1.2.0"]))(
    "accepts the technical pricing %s payload",
    (name, payload) => {
      const validate = ajv.getSchema(
        `https://atlas.example/contracts/schemas/v1.2.0/${name}.schema.json`,
      );
      expect(validate, `missing validator for ${name}`).toBeTypeOf("function");
      expect(validate?.(payload), JSON.stringify(validate?.errors)).toBe(true);
    },
  );

  it.each(Object.entries(examplesByVersion["v1.3.0"]))(
    "accepts the terms drafting %s payload",
    (name, payload) => {
      const validate = ajv.getSchema(
        `https://atlas.example/contracts/schemas/v1.3.0/${name}.schema.json`,
      );
      expect(validate, `missing validator for ${name}`).toBeTypeOf("function");
      expect(validate?.(payload), JSON.stringify(validate?.errors)).toBe(true);
    },
  );

  it.each(Object.entries(examplesByVersion["v1.4.0"]))(
    "accepts the governance-era %s payload",
    (name, payload) => {
      const validate = ajv.getSchema(
        `https://atlas.example/contracts/schemas/v1.4.0/${name}.schema.json`,
      );
      expect(validate, `missing validator for ${name}`).toBeTypeOf("function");
      expect(validate?.(payload), JSON.stringify(validate?.errors)).toBe(true);
    },
  );

  it("rejects unknown reconstruction-result fields", () => {
    const validate = ajv.getSchema(
      "https://atlas.example/contracts/schemas/v1.1.0/exposure-reconstruction-result.schema.json",
    );
    expect(
      validate?.({
        ...examplesByVersion["v1.1.0"]["exposure-reconstruction-result"],
        unapprovedAction: "change treaty terms",
      }),
    ).toBe(false);
    expect(validate?.errors?.[0]?.keyword).toBe("additionalProperties");
  });

  it("keeps the versions registry aligned with public schemas", () => {
    const registry = JSON.parse(
      readFileSync(path.join(contractsRoot, "versions.json"), "utf8"),
    );
    for (const [name, entry] of Object.entries<{
      current: string;
      supported: string[];
      schema: string;
    }>(registry.contracts)) {
      expect(entry.supported).toContain(entry.current);
      const schema = JSON.parse(
        readFileSync(path.join(contractsRoot, entry.schema), "utf8"),
      );
      expect(schema.$id).toContain(`/${name}.schema.json`);
    }
    expect(registry.contracts["canonical-exposure"].current).toBe("1.5.0");
    expect(registry.contracts["canonical-exposure"].supported).toEqual([
      "1.0.0",
      "1.1.0",
      "1.5.0",
    ]);
  });

  it("uses unique, versioned blocking issue rules", () => {
    const config = JSON.parse(
      readFileSync(
        path.join(
          contractsRoot,
          "config",
          "blocking-issues.v1.0.0.json",
        ),
        "utf8",
      ),
    );
    expect(config.contractVersion).toBe("1.0.0");
    const codes = config.rules.map(
      (rule: { code: string }) => rule.code,
    );
    expect(new Set(codes).size).toBe(codes.length);
    expect(
      config.rules.some((rule: { blocking: boolean }) => rule.blocking),
    ).toBe(true);
  });
});

describe("generated models", () => {
  it("are synchronized with the JSON Schema sources", () => {
    expect(() =>
      execFileSync(
        process.execPath,
        ["contracts/scripts/generate.mjs", "--check"],
        {
          cwd: path.resolve(contractsRoot, ".."),
          stdio: "pipe",
        },
      ),
    ).not.toThrow();
  });
});
