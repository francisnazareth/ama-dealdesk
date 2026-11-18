import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const contractsRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "contracts",
);
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
for (const version of readdirSync(join(contractsRoot, "schemas"), {
  withFileTypes: true,
}).filter((entry) => entry.isDirectory())) {
  const schemaRoot = join(contractsRoot, "schemas", version.name);
  for (const fileName of readdirSync(schemaRoot).filter((name) =>
    name.endsWith(".schema.json"),
  )) {
    ajv.addSchema(
      JSON.parse(readFileSync(join(schemaRoot, fileName), "utf8")),
    );
  }
}

export function validateContract(contractName, value, definition) {
  const registry = contractVersions();
  const entry = registry.contracts[contractName];
  const schema = entry
    ? JSON.parse(readFileSync(join(contractsRoot, entry.schema), "utf8"))
    : null;
  const validator = schema ? ajv.getSchema(`${schema.$id}${definition ? `#/$defs/${definition}` : ""}`) : null;
  if (!validator) {
    throw new Error(`Unknown contract: ${contractName}`);
  }
  if (!validator(value)) {
    throw new ContractValidationError(
      contractName,
      (validator.errors ?? []).map((error) => ({
        path: error.instancePath || "$",
        message: error.message ?? "is invalid",
      })),
    );
  }
  return value;
}

export function contractVersions() {
  return JSON.parse(
    readFileSync(join(contractsRoot, "versions.json"), "utf8"),
  );
}

export function blockingIssueCategories() {
  const config = JSON.parse(
    readFileSync(
      join(
        contractsRoot,
        "config",
        "blocking-issues.v1.0.0.json",
      ),
      "utf8",
    ),
  );
  return config.rules
    .filter((rule) => rule.blocking && rule.category)
    .map((rule) => rule.category);
}

export class ContractValidationError extends Error {
  constructor(contractName, errors) {
    super(`${contractName} failed contract validation`);
    this.contractName = contractName;
    this.errors = errors;
  }
}
