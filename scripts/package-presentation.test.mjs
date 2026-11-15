// @vitest-environment node
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { packagePresentation } from "./package-presentation.mjs";

const temporaryDirectories = [];
async function temporaryDirectory() {
  const directory = await mkdtemp(join(tmpdir(), "atlas-presentation-"));
  temporaryDirectories.push(directory);
  return directory;
}
afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(directory =>
    rm(directory, { recursive: true, force: true }),
  ));
});

it("packages the deck with public asset URLs without publishing unrelated documents", async () => {
  const outputDirectory = await temporaryDirectory();
  await packagePresentation({ outputDirectory });
  const html = await readFile(join(outputDirectory, "index.html"), "utf8");
  expect(html).toContain('id="azureArchitecture"');
  expect(html).toContain('class="stream-video-link"');
  expect(html).toContain('src="/images/nm-scene1-fields.png"');
  expect(html).not.toContain("../public/");
  expect(await readFile(join(outputDirectory, "microsoft-logo.png"))).toEqual(
    await readFile(new URL("../docs/microsoft-logo.png", import.meta.url)),
  );
  const published = await readdir(outputDirectory);
  expect(published).toContain("atlas-azure-solution-architecture.svg");
  expect(published.some(file => file.endsWith(".pptx") || file.endsWith(".mp4"))).toBe(false);
});

it("fails explicitly when a required presentation asset is missing", async () => {
  const docsDirectory = await temporaryDirectory();
  await writeFile(join(docsDirectory, "atlas-reinsurance-story.html"), "<html></html>");
  await expect(packagePresentation({
    docsDirectory, outputDirectory: await temporaryDirectory(),
  })).rejects.toMatchObject({ code: "ENOENT" });
});
