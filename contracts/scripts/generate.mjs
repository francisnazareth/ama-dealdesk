import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const contractsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");
let strictDomainModels = false;
const schemaVersions = (await readdir(path.join(contractsRoot, "schemas"), {
  withFileTypes: true,
}))
  .filter((entry) => entry.isDirectory() && /^v\d+\.\d+\.\d+$/.test(entry.name))
  .map((entry) => entry.name)
  .sort();

function refName(ref) {
  const fragment = ref.split("#")[1] ?? "";
  return fragment.split("/").at(-1);
}

function tsType(schema) {
  if (schema.$ref) return refName(schema.$ref);
  if (strictDomainModels && schema.oneOf) return schema.oneOf.map(tsType).join(" | ");
  if (schema.anyOf) return schema.anyOf.map(tsType).join(" | ");
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  if (Array.isArray(schema.type)) {
    return schema.type.map((type) => tsType({ type })).join(" | ");
  }
  if (schema.type === "array") return `Array<${tsType(schema.items)}>`;
  if (schema.type === "object") {
    if (schema.additionalProperties && !schema.properties) {
      return schema.additionalProperties === true
        ? "Record<string, unknown>"
        : `Record<string, ${tsType(schema.additionalProperties)}>`;
    }
    const required = new Set(schema.required ?? []);
    const fields = Object.entries(schema.properties ?? {}).map(
      ([name, value]) => {
        const propertyName = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)
          ? name
          : JSON.stringify(name);
        return `  ${propertyName}${required.has(name) ? "" : "?"}: ${tsType(value)};`;
      },
    );
    return fields.length ? `{\n${fields.join("\n")}\n}` : "Record<string, never>";
  }
  return { string: "string", number: "number", integer: "number", boolean: "boolean", null: "null" }[
    schema.type
  ] ?? "unknown";
}

function tsDeclaration(name, schema) {
  const type = tsType(schema);
  return type.startsWith("{")
    ? `export interface ${name} ${type}\n`
    : `export type ${name} = ${type};\n`;
}

function pythonUnion(schemas, nested) {
  const types = schemas.map(item => pythonType(item, nested));
  // None | None is not a valid Python type expression.
  return types.filter((type, index) => type !== "None" || types.indexOf(type) === index).join(" | ");
}

function pythonType(schema, nested = false) {
  if (schema.$ref) return refName(schema.$ref);
  if (strictDomainModels && schema.oneOf) return pythonUnion(schema.oneOf, nested);
  if (schema.anyOf) return pythonUnion(schema.anyOf, nested);
  if (schema.const !== undefined) return `Literal[${JSON.stringify(schema.const)}]`;
  if (schema.enum) return `Literal[${schema.enum.map((value) => JSON.stringify(value)).join(", ")}]`;
  if (Array.isArray(schema.type)) {
    const nonNull = schema.type.filter((type) => type !== "null");
    const mapped = nonNull.map((type) => pythonType({ type })).join(" | ");
    return schema.type.includes("null") ? `${mapped} | None` : mapped;
  }
  if (schema.type === "array") return `list[${pythonType(schema.items, strictDomainModels)}]`;
  if (schema.type === "object") {
    if (strictDomainModels && schema.additionalProperties && typeof schema.additionalProperties === "object") {
      const key = schema.propertyNames
        ? `Annotated[str, Field(pattern=${JSON.stringify(schema.propertyNames.pattern)})]`
        : "str";
      const value = schema.additionalProperties;
      const constraints = [];
      if (value.minimum !== undefined) constraints.push(`ge=${value.minimum}`);
      if (value.maximum !== undefined) constraints.push(`le=${value.maximum}`);
      const type = constraints.length
        ? `Annotated[${pythonType(value)}, Field(${constraints.join(", ")})]`
        : pythonType(value);
      return `dict[${key}, ${type}]`;
    }
    return "dict[str, Any]";
  }
  if (schema.type === "string" && schema.format === "date") return "date";
  if (schema.type === "string" && schema.format === "date-time") return "datetime";
  const type = { string: "str", number: "float", integer: strictDomainModels ? "JsonInteger" : "int", boolean: "bool", null: "None" }[
    schema.type
  ] ?? "Any";
  if (strictDomainModels && nested) {
    const options = [];
    if (schema.minLength !== undefined) options.push(`min_length=${schema.minLength}`);
    if (schema.maxLength !== undefined) options.push(`max_length=${schema.maxLength}`);
    if (schema.minimum !== undefined) options.push(`ge=${schema.minimum}`);
    if (schema.maximum !== undefined) options.push(`le=${schema.maximum}`);
    if (schema.pattern !== undefined) options.push(`pattern=${JSON.stringify(schema.pattern)}`);
    if (options.length) return `Annotated[${type}, Field(${options.join(", ")})]`;
  }
  return type;
}

function pythonField(schema, required, alias) {
  const options = [];
  if (alias) options.push(`alias=${JSON.stringify(alias)}`);
  if (schema.minLength !== undefined) options.push(`min_length=${schema.minLength}`);
  if (schema.maxLength !== undefined) options.push(`max_length=${schema.maxLength}`);
  if (schema.pattern !== undefined) options.push(`pattern=${JSON.stringify(schema.pattern)}`);
  if (schema.minimum !== undefined) options.push(`ge=${schema.minimum}`);
  if (schema.maximum !== undefined) options.push(`le=${schema.maximum}`);
  if (schema.minItems !== undefined) options.push(`min_length=${schema.minItems}`);
  const hasDefault = Object.hasOwn(schema, "default");
  if (schema.type === "array" && hasDefault && Array.isArray(schema.default)) {
    return `Field(default_factory=list${options.length ? `, ${options.join(", ")}` : ""})`;
  }
  const defaultValue = required ? "..." : hasDefault ? JSON.stringify(schema.default) : "None";
  return options.length || hasDefault ? `Field(${defaultValue}${options.length ? `, ${options.join(", ")}` : ""})` : required ? "" : "None";
}

function pythonDeclaration(name, schema) {
  if (strictDomainModels && schema.oneOf) {
    return `class ${name}(RootModel[${pythonType(schema)}]):\n    pass\n`;
  }
  if (schema.type !== "object") {
    return `${name}: TypeAlias = ${pythonType(schema)}\n`;
  }
  const required = new Set(schema.required ?? []);
  const fields = Object.entries(schema.properties ?? {}).map(([fieldName, value]) => {
    const isRequired = required.has(fieldName);
    const annotation = `${pythonType(value)}${isRequired || pythonType(value).includes("None") ? "" : " | None"}`;
    const needsAlias = strictDomainModels && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(fieldName);
    const field = pythonField(value, isRequired, needsAlias ? fieldName : undefined);
    const name = needsAlias ? fieldName.replaceAll(/[^A-Za-z0-9_]/g, "_") : fieldName;
    return `    ${name}: ${annotation}${field ? ` = ${field}` : ""}`;
  });
  return `class ${name}(ContractModel):\n${fields.length ? fields.join("\n") : "    pass"}\n`;
}

function externalCommonRefs(schema) {
  const refs = new Set();
  function visit(value) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") {
      if (typeof value.$ref === "string" && value.$ref.startsWith("common.schema.json")) {
        refs.add(refName(value.$ref));
      }
      Object.values(value).forEach(visit);
    }
  }
  visit(schema);
  return [...refs].sort();
}

function generateTypeScript(version, fileName, schema) {
  const refs = externalCommonRefs(schema);
  const imports = refs.length
    ? `import type { ${refs.join(", ")} } from "./common.js";\n\n`
    : "";
  const declarations = [
    ...Object.entries(schema.$defs ?? {}).map(([name, value]) => tsDeclaration(name, value)),
    ...(schema.title && schema.type ? [tsDeclaration(schema.title, schema)] : []),
  ];
  return `// Generated from schemas/${version}/${fileName}. Do not edit.\n${imports}${declarations.join("\n")}`;
}

function generatePython(version, fileName, schema) {
  const refs = externalCommonRefs(schema);
  const imports = refs.length ? `from .common import ${refs.join(", ")}\n` : "";
  const declarations = [
    ...Object.entries(schema.$defs ?? {}).map(([name, value]) => pythonDeclaration(name, value)),
    ...(schema.title && schema.type ? [pythonDeclaration(schema.title, schema)] : []),
  ];
  return `# Generated from schemas/${version}/${fileName}. Do not edit.
from datetime import date, datetime
from typing import ${strictDomainModels ? "Annotated, " : ""}Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field${strictDomainModels ? ", RootModel, BeforeValidator" : ""}
${imports}

class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid"${strictDomainModels ? ", strict=True" : ""})
${strictDomainModels ? `
# JSON Schema integers include whole-valued JSON numbers such as 1.0, but not strings or booleans.
JsonInteger: TypeAlias = Annotated[int, BeforeValidator(
    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
)]
` : ""}

${declarations.join("\n\n")}`;
}

async function syncFile(filePath, content) {
  if (checkOnly) {
    let existing;
    try {
      existing = await readFile(filePath, "utf8");
    } catch {
      throw new Error(`Missing generated file: ${path.relative(contractsRoot, filePath)}`);
    }
    if (existing !== content) {
      throw new Error(`Generated file is out of sync: ${path.relative(contractsRoot, filePath)}`);
    }
    return;
  }
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content, "utf8");
}

for (const version of schemaVersions) {
  strictDomainModels = ["v1.5.0", "v1.6.0", "v1.7.0", "v1.8.0", "v1.9.0", "v1.12.0"].includes(version);
  const schemaRoot = path.join(contractsRoot, "schemas", version);
  const schemaFiles = (await readdir(schemaRoot))
    .filter((name) => name.endsWith(".schema.json"))
    .sort();
  const schemas = new Map(
    await Promise.all(
      schemaFiles.map(async (name) => [
        name,
        JSON.parse(await readFile(path.join(schemaRoot, name), "utf8")),
      ]),
    ),
  );
  const outputSubdirectory = version === "v1.0.0"
    ? ""
    : version.replaceAll(".", "_");

  for (const [fileName, schema] of schemas) {
    const moduleName = fileName.replace(".schema.json", "").replaceAll("-", "_");
    await syncFile(
      path.join(contractsRoot, "generated", "typescript", outputSubdirectory, `${moduleName}.ts`),
      generateTypeScript(version, fileName, schema),
    );
    await syncFile(
      path.join(contractsRoot, "generated", "python", outputSubdirectory, `${moduleName}.py`),
      generatePython(version, fileName, schema),
    );
  }

  const pythonModules = schemaFiles.map((name) =>
    name.replace(".schema.json", "").replaceAll("-", "_"),
  );
  await syncFile(
    path.join(contractsRoot, "generated", "python", outputSubdirectory, "__init__.py"),
    `# Generated contract package. Import models from their versioned modules.\n__all__ = ${JSON.stringify(pythonModules)}\n`,
  );
}

console.log(checkOnly ? "Contract models are in sync." : "Generated contract models.");
