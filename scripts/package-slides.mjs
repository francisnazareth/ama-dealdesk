import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

export function packageSlides({ root = repositoryRoot, output = join(root, "dist", "slides") } = {}) {
  const source = pathToFileURL(join(root, "docs", "atlas-reinsurance-story.html"));
  const dom = new JSDOM(readFileSync(source, "utf8"));
  const assets = new Map();
  try {
    for (const element of dom.window.document.querySelectorAll("[src], [href], [poster]")) {
      for (const attribute of ["src", "href", "poster"]) {
        const value = element.getAttribute(attribute);
        if (!value || value.startsWith("#")) continue;
        const url = new URL(value, source);
        if (url.protocol !== "file:") continue;
        const file = fileURLToPath(url);
        const path = relative(root, file);
        if (isAbsolute(path) || path.startsWith(`..${sep}`)
          || !["docs", "public", "videos"].includes(path.split(sep)[0])
          || !/\.(png|jpe?g|svg|webp|gif|mp4|webm|mp3)$/i.test(path)) {
          throw new Error(`Presentation references an unsupported asset: ${value}`);
        }
        if (!statSync(file).isFile()) throw new Error(`Presentation asset is not a file: ${value}`);
        const destination = join("assets", path);
        assets.set(destination, file);
        element.setAttribute(attribute, destination.split(sep).map(encodeURIComponent).join("/") + url.search + url.hash);
      }
    }
    mkdirSync(output, { recursive: true });
    for (const [destination, file] of assets) {
      const target = join(output, destination);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(file, target);
    }
    writeFileSync(join(output, "index.html"), dom.serialize());
    return assets.size;
  } finally {
    dom.window.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(`Packaged /slides/ with ${packageSlides()} referenced media assets.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
