import { mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
await mkdir(new URL("schemas/v1.8.0/", root), { recursive: true });
for (const name of ["supporting-evidence", "supporting-evidence-intake"]) {
  const schema = JSON.parse(await readFile(new URL(`schemas/v1.6.0/${name}.schema.json`, root), "utf8"));
  schema.$id = schema.$id.replace("v1.6.0", "v1.8.0");
  schema.properties.schemaVersion = { type: "string", enum: ["1.6.0", "1.8.0"] };
  for (const kind of ["ConfirmedEvent", "ConfirmedDevelopment"]) {
    const legacy = schema.$defs[kind];
    const generic = structuredClone(legacy);
    delete generic.properties.of_which_agravis_indexed_eur_m;
    generic.required = generic.required.filter((key) => key !== "of_which_agravis_indexed_eur_m");
    Object.assign(generic.properties, {
      key_account_id: { type: "string", pattern: "^KA-[A-Z0-9]+(?:-[A-Z0-9]+)*$" },
      of_which_key_account_indexed_eur_m: { type: ["number", "null"] },
    });
    generic.required.push("key_account_id", "of_which_key_account_indexed_eur_m");
    delete schema.$defs[kind];
    schema.$defs[`Legacy${kind}`] = legacy;
    schema.$defs[`Account${kind}`] = generic;
    schema.$defs[kind] = {
      oneOf: [
        { $ref: `#/$defs/Legacy${kind}` },
        { $ref: `#/$defs/Account${kind}` },
      ],
    };
  }
  schema.$defs.LossConfirmation = schema.properties.lossConfirmation.anyOf[0];
  schema.properties.lossConfirmation = {
    anyOf: [{ $ref: "#/$defs/LossConfirmation" }, { type: "null" }],
  };
  await writeFile(new URL(`schemas/v1.8.0/${name}.schema.json`, root), `${JSON.stringify(schema, null, 2)}\n`);
}
const terms = JSON.parse(await readFile(new URL("schemas/v1.5.0/treaty-terms.schema.json", root), "utf8"));
terms.$id = terms.$id.replace("v1.5.0", "v1.8.0");
terms.properties.schemaVersion.enum.push("1.8.0");
terms.properties.clauseRefs = {
  type: "array", uniqueItems: true, items: { type: "string", pattern: "^CL-[A-Z]+-[0-9]{3}$" },
};
await writeFile(new URL("schemas/v1.8.0/treaty-terms.schema.json", root), `${JSON.stringify(terms, null, 2)}\n`);
