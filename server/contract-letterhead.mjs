import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const prefix = "contract-letterhead/";
const directory = () => join(process.env.DATA_RUNS_DIR ?? join("data", "runs"), "contract-letterhead");

export async function loadContractLetterhead(organization, results, generatedAt) {
  const cutoff = generatedAt ? new Date(generatedAt).toISOString().replaceAll(":", "-") : null;
  const eligible = name => name.endsWith(".json") && (!cutoff || basename(name).slice(0, 24) <= cutoff);
  let latest;
  let saved;
  if (results) {
    for await (const blob of results.listBlobsFlat({ prefix })) {
      if (eligible(blob.name) && (!latest || blob.name > latest)) latest = blob.name;
    }
    if (latest) {
      const response = await results.getBlobClient(latest).download();
      const chunks = [];
      for await (const chunk of response.readableStreamBody) chunks.push(Buffer.from(chunk));
      saved = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    }
  } else {
    let files;
    try {
      files = await readdir(directory());
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      files = [];
    }
    latest = files.filter(eligible).sort().at(-1);
    if (latest) saved = JSON.parse(await readFile(join(directory(), latest), "utf8"));
  }
  if (!saved) return organization;
  if (typeof saved.legalName !== "string" || !saved.legalName.trim() ||
    !Array.isArray(saved.addressLines) || !saved.addressLines.every(line => typeof line === "string") ||
    (saved.logoPath !== null && typeof saved.logoPath !== "string")) {
    throw new TypeError("The saved organisation letterhead is invalid.");
  }
  return {
    ...organization,
    contractLetterhead: {
      legalName: saved.legalName, addressLines: saved.addressLines, logoPath: saved.logoPath,
    },
  };
}

export async function saveContractLetterhead({ draft, letterhead, actor, reason, results, occurredAt = new Date().toISOString() }) {
  if (!letterhead.legalName?.trim() || !letterhead.addressLines.length || !reason?.trim()) {
    throw new TypeError("A legal name, address and reason are required to update organisation defaults.");
  }
  const saved = {
    ...letterhead,
    draftId: draft.id,
    draftVersion: draft.draftVersion,
    savedAt: occurredAt,
    decidedBy: { userId: actor.userId, email: actor.email },
    reason: reason.trim(),
  };
  const name = `${occurredAt.replaceAll(":", "-")}-${randomUUID()}.json`;
  const body = JSON.stringify(saved, null, 2);
  if (results) {
    await results.getBlockBlobClient(`${prefix}${name}`).upload(body, Buffer.byteLength(body), {
      conditions: { ifNoneMatch: "*" },
      blobHTTPHeaders: { blobContentType: "application/json; charset=utf-8" },
    });
  } else {
    await mkdir(directory(), { recursive: true });
    await writeFile(join(directory(), name), body, { flag: "wx" });
  }
  return saved;
}
