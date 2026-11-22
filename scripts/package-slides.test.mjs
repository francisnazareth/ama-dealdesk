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
  const dom = new JSDOM(readFileSync(join(output, "index.html"), "utf8"), { url: "https://atlas.invalid/slides/", runScripts: "outside-only" });
  try {
    const document = dom.window.document;
    dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    dom.window.ResizeObserver = class { observe() {} disconnect() {} };
    Object.defineProperty(dom.window.HTMLElement.prototype, "offsetParent", { get() { return this.parentElement; } });
    dom.window.SVGElement.prototype.getBBox = () => ({ x: 18, y: 216, width: 64, height: 62 });
    dom.window.HTMLElement.prototype.animate = () => ({ cancel() {} });
    dom.window.HTMLMediaElement.prototype.pause = () => {};
    dom.window.eval(document.getElementById("agenda-renderer").textContent);
    dom.window.eval(document.getElementById("presentation-effects").textContent);
    const mainScript = [...document.querySelectorAll("script:not([id])")].find(script => script.textContent.includes("const mainSlides"));
    dom.window.eval(mainScript.textContent);
    expect(document.querySelectorAll("#trustCompanies image")).toHaveLength(14);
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
    expect(existsSync(join(output, "assets", "public", "images", "logo-ankerholt.png"))).toBe(true);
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
