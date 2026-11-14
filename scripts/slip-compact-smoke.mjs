// Runs against Vite with a Playwright Page; the fixture route exists only in this browser.
export async function smokeSlipCompact(page, { baseURL = "http://127.0.0.1:5178", screenshot, keyTermsScreenshot, source } = {}) {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  await page.goto(baseURL);
  const clockMeta = await page.locator('meta[name="atlas-demo-today"]').evaluate(node => node.outerHTML);
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.route("**/__slip-compact-smoke", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="en"><head><meta charset="utf-8">${clockMeta}<title>Broker slip compact preview</title></head>
      <body><main id="root" style="width:420px;margin:20px auto"></main><script type="module" src="/@vite/client"></script><script type="module">
      import RefreshRuntime from "/@react-refresh";
      RefreshRuntime.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => type => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      </script><script type="module">
      import React from "/node_modules/.vite/deps/react.js";
      import ReactDOM from "/node_modules/.vite/deps/react-dom_client.js";
      import { SlipInputCard } from "/src/submission/visualisation/SlipVisualisation.tsx";
      import "/src/styles.css";
      const read = name => fetch("/sample-documents/nordmarsch-inputs/nordmarsch-seed-data/" + name).then(response => {
        if (!response.ok) throw new Error("Cannot load fixture: " + name);
        return response.json();
      });
      const [currentTerms, priorTerms, model] = await Promise.all([
        read("21_current_2027_treaty_terms_from_slip.json"), read("10_prior_2026_bound_treaty_terms.json"),
        read("22_current_2027_cat_model_results_from_intake.json")
      ]);
      const source = ${JSON.stringify(source ?? null).replaceAll("<", "\\u003c")};
      const service = { getInputVisualisationSource: async () => source ?? ({currentTerms, priorTerms}) };
      ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(SlipInputCard, {
        submissionId:"smoke", umr:currentTerms.umr, service, helperText:"Layers, limits, rates, clauses",
        files:[{localId:"slip",fileId:"slip",file:new File([],"Broker Slip.docx"),displaySize:2048,
          documentType:"broker_slip",state:"ready",progress:100,facts:[],issues:[]}],
        onFiles:()=>{},onRemove:()=>{},onRetry:()=>{},onData:()=>{},
        modelEp:model.oep.map(point=>({returnPeriod:point.returnPeriod,oepBlended:point.blended/1e6})),
        modelAal:model.aalTotal.blended/1e6
      }));
      </script></body></html>`,
  }));
  await page.goto(`${baseURL}/__slip-compact-smoke`);
  const visualise = page.getByRole("tab", { name: "Visualise", exact: true });
  await visualise.waitFor();
  check(await page.getByText("Broker Slip.docx", { exact: true }).isVisible(), "File summary changed");
  await visualise.click();
  await page.getByRole("region", { name: "Broker slip programme visualisation" }).waitFor();
  const text = await page.locator(".slip-compact").innerText();
  for (const value of ["EUR 195m", "EUR 14.52m", "+24%", "+20m vs 70 xs 120", "EUR 2.52m", "86.5m", "119.5m", "AAL 11.5 sits below retention"]) {
    check(text.includes(value), `Missing parsed value: ${value}`);
  }
  const geometry = await page.locator(".document-card").evaluate(card => {
    const cards = [...card.querySelectorAll(".slip-layer-card")].map(node => node.getBoundingClientRect());
    const leaders = [...card.querySelectorAll(".slip-leaders line")].map(node => {
      const svg = node.ownerSVGElement;
      const point = svg.createSVGPoint();
      point.x = node.x2.baseVal.value;
      point.y = node.y2.baseVal.value;
      return point.matrixTransform(svg.getScreenCTM()).y;
    });
    const bands = [...card.querySelectorAll("[data-band]")];
    return {
      width: card.getBoundingClientRect().width, scrollWidth: card.scrollWidth, clientWidth: card.clientWidth,
      overflow: [...card.querySelectorAll("*")].filter(node => node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 1).map(node => node.className),
      heights: cards.map(rect => rect.height),
      leaderOffsets: cards.map((rect, index) => Math.abs(leaders[index] - rect.top - rect.height / 2)),
      bandRatio: Number(bands[3].getAttribute("height")) / Number(bands[0].getAttribute("height")),
      smallText: [...card.querySelectorAll(".slip-compact *")].filter(node => node.childNodes.length && [...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim()) && parseFloat(getComputedStyle(node).fontSize) < 12).map(node => node.tagName),
    };
  });
  check(geometry.width === 420 && geometry.scrollWidth <= geometry.clientWidth, "420px card overflows");
  check(!geometry.overflow.length, `Content overflows: ${geometry.overflow.join(", ")}`);
  check(Math.max(...geometry.heights) - Math.min(...geometry.heights) < 1, "Layer card heights differ");
  check(geometry.leaderOffsets.every(value => value < 2), "Leader lines miss card centres");
  check(Math.abs(geometry.bandRatio - 6) < 0.001, "Tower is not to scale");
  check(!geometry.smallText.length, "Text is smaller than 12px");
  await page.getByRole("article", { name: "L4 layer details" }).focus();
  check(await page.locator(".slip-layer-changed").evaluate(node => node.classList.contains("slip-layer-hovered")), "Keyboard highlight missing");
  if (screenshot) await page.locator(".document-card").screenshot({ path: screenshot });
  await page.getByRole("tab", { name: "File", exact: true }).click();
  check(await page.getByText("Broker Slip.docx", { exact: true }).isVisible(), "File summary was not preserved");
  check(await page.locator(".slip-compact").count() === 0, "Compact content leaked into File tab");
  await visualise.click();
  await page.setViewportSize({ width: 1280, height: 720 });
  const maximise = page.getByRole("button", { name: "Maximise broker slip view" });
  await maximise.click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const views = ["Tower + model", "Expiring vs proposed", "Key terms"];
  const dialogGeometry = [];
  for (const width of [1280, 1920]) {
    await page.setViewportSize({ width, height: 720 });
    for (const name of views) {
      await dialog.getByRole("tab", { name, exact: true }).click();
      const measurements = await dialog.evaluate(node => {
        const body = node.querySelector(".input-dialog-view");
        const smallText = [...node.querySelectorAll(".slip-dialog-view svg text")].filter(text => parseFloat(getComputedStyle(text).fontSize) * Math.abs(text.getScreenCTM().a) < 11.95).map(text => text.textContent);
        return { width: node.clientWidth, scrollWidth: node.scrollWidth, bodyWidth: body.clientWidth, bodyScrollWidth: body.scrollWidth, verticallyScrollable: body.scrollHeight > body.clientHeight, smallText };
      });
      check(measurements.scrollWidth <= measurements.width && measurements.bodyScrollWidth <= measurements.bodyWidth, `${name} overflows at ${width}px`);
      check(!measurements.smallText.length, `${name} has undersized chart text at ${width}px: ${measurements.smallText.join(", ")}`);
      dialogGeometry.push({ view: name, ...measurements });
      check(await dialog.locator("table").count() === 0, "Old comparison table remains");
    }
  }
  check((await dialog.innerText()).includes("Max aggregate across programme: EUR 390m"), "Reinstatement total missing");
  if (!source) check((await dialog.innerText()).includes("Schedule not reported"), "Missing payment schedule was fabricated");
  else {
    check((await dialog.innerText()).includes("4 × EUR 3.63m"), "Source payment schedule missing");
    const dates = source.submissionBrief?.dates;
    for (const date of [dates?.submission, dates?.quoteDeadline, dates?.firmOrderDeadline].filter(Boolean)) {
      const label = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
      check((await dialog.locator(".slip-timeline-dates").innerText()).includes(label), `Source placement date missing: ${label}`);
    }
  }
  if (keyTermsScreenshot) {
    await page.setViewportSize({ width: 1500, height: 1200 });
    await dialog.screenshot({ path: keyTermsScreenshot });
  }
  await dialog.getByRole("tab", { name: "Expiring vs proposed", exact: true }).click();
  check((await dialog.innerText()).includes("Lower rates save 0.97m; the extra 20m on L4 adds 0.56m."), "Bridge takeaway is incorrect");
  await page.keyboard.press("Escape");
  check(await maximise.evaluate(node => node === document.activeElement), "Focus did not return to maximise");
  geometry.dialog = dialogGeometry;
  return geometry;
}
