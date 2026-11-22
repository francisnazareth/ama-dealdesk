// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { afterEach, expect, it } from "vitest";
import { packageSlides } from "./package-slides.mjs";

const directories = [];
const temporary = () => {
  const directory = mkdtempSync(join(tmpdir(), "atlas-slide-package-"));
  directories.push(directory);
  return directory;
};
afterEach(() => directories.splice(0).forEach(directory => rmSync(directory, { recursive: true, force: true })));

it("packages the actual deck and every referenced media file without publishing unrelated documents", () => {
  const output = temporary();
  const root = fileURLToPath(new URL("../", import.meta.url));
  const count = packageSlides({ output });
  const dom = new JSDOM(readFileSync(join(output, "index.html"), "utf8"), { url: "https://atlas.invalid/slides/" });
  try {
    const paths = new Set();
    for (const element of dom.window.document.querySelectorAll("[src], [href], [poster]")) {
      for (const attribute of ["src", "href", "poster"]) {
        const value = element.getAttribute(attribute);
        if (!value || value.startsWith("#")) continue;
        expect(value).toMatch(/^assets\//);
        const path = decodeURIComponent(value);
        paths.add(path);
        expect(statSync(join(output, path)).size).toBe(statSync(join(root, path.slice("assets/".length))).size);
        expect(new URL(value, dom.window.document.URL).pathname).toMatch(/^\/slides\/assets\//);
      }
    }
    expect(paths.size).toBe(count);
    expect(dom.window.document.querySelector("video source").getAttribute("src")).toBe("assets/videos/nordmarsch_with_music.mp4");
    expect(dom.window.document.querySelectorAll(".slide").length).toBeGreaterThan(20);
    expect(existsSync(join(output, "assets", "docs", "security.md"))).toBe(false);
    expect(existsSync(join(output, "assets", "videos", "nordmarsch-intro-20s.mp4"))).toBe(false);
  } finally {
    dom.window.close();
  }
});

it.each([
  ["../videos/missing.mp4", /ENOENT/],
  ["../appsettings/organization.json", /unsupported asset/],
  ["../../private.png", /unsupported asset/],
])("fails the build explicitly for missing or out-of-scope assets: %s", (src, message) => {
  const root = temporary();
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs", "atlas-reinsurance-story.html"), `<img src="${src}">`);
  expect(() => packageSlides({ root })).toThrow(message);
});
