import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const sourceDirectory = fileURLToPath(new URL("../docs/", import.meta.url));
const destinationDirectory = fileURLToPath(new URL("../dist/presentation/", import.meta.url));
const assets = [
  "microsoft-logo.png",
  "francis_profile_new_1.jpg",
  "alpenkreuz-re-logo.png",
  "westerstein-ceo-profile.png",
  "wharfside-broker-logo.png",
  "atlas-azure-solution-architecture.svg",
];

export async function packagePresentation({
  docsDirectory = sourceDirectory, outputDirectory = destinationDirectory,
} = {}) {
  const html = await readFile(join(docsDirectory, "atlas-reinsurance-story.html"), "utf8");
  await mkdir(outputDirectory, { recursive: true });
  await Promise.all(assets.map(asset =>
    copyFile(join(docsDirectory, asset), join(outputDirectory, asset)),
  ));
  await writeFile(join(outputDirectory, "index.html"), html.replaceAll("../public/", "/"), "utf8");
  return outputDirectory;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  packagePresentation().then(directory => {
    console.log(`Presentation packaged: ${directory}`);
  }).catch(error => {
    console.error("Presentation packaging failed:", error.message);
    process.exitCode = 1;
  });
}
