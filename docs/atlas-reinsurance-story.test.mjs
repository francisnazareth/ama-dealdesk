// @vitest-environment node
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const html = readFileSync(new URL("./atlas-reinsurance-story.html", import.meta.url), "utf8");
const architectureSvg = readFileSync(new URL("./atlas-azure-solution-architecture.svg", import.meta.url), "utf8");
const expectedItems = [
  ["01", "One storm, four companies", "How a hailstorm on a farm becomes a reinsurer's problem"],
  ["02", "The decision on the table", "€195m of cover, four days to quote, and an offer priced below cost"],
  ["03", "Atlas Workbench: impact and live demo", "Underwriter hours, pilot targets, and five agents supporting the decision"],
  ["04", "Who decides what", "What agents may do on their own, and what needs a human"],
  ["05", "How it's built, and why", "Architecture, the trade-offs, security and Swiss regulation"],
  ["06", "Does it work, and what does it cost", "Evaluation results, running costs, known gaps"],
  ["07", "Recommendation and Q&A", "What we're asking you to approve"],
];

describe("presentation agenda", () => {
  let dom;
  let document;
  const render = () => dom.window.eval(document.getElementById("agenda-renderer").textContent);
  const addDivider = (index) => {
    const slide = document.createElement("section");
    slide.className = "slide";
    slide.setAttribute("data-agenda", "");
    slide.setAttribute("data-active-index", index);
    document.querySelector(".deck").append(slide);
    return slide;
  };

  beforeEach(() => {
    dom = new JSDOM(html, { runScripts: "outside-only" });
    document = dom.window.document;
  });

  it("shows the corrected book, storm-loss and retention figures on slide 5", () => {
    const slide = document.querySelectorAll(".slide")[4];
    expect(slide.querySelector("h2").textContent).toBe("One customer is manageable, thousands is risky");
    expect(slide.querySelector(".accumulation-image").getAttribute("src")).toBe("../public/images/rhine-flood-farmland.png");
    expect(slide.querySelector(".storm").textContent.trim()).toBe("One severe storm");
    expect(slide.querySelector(".grid-legend").textContent).toBe("Each square = a group of insured sites");
    expect([...slide.querySelectorAll(".accumulation-figure")].map(tile => [
      tile.querySelector("strong").textContent, tile.querySelector("span").textContent,
    ])).toEqual([
      ["€65.2bn", "insured, 101,640 locations"],
      ["€86.5m", "one storm, one year (1-in-100)"],
      ["€15m", "what Weserstein keeps"],
    ]);
    expect(slide.querySelector(".risk-stat")).toBeNull();
    expect(slide.querySelector(".accumulation-copy > h3, .accumulation-copy > p")).toBeNull();
    expect(slide.querySelector(".takeaway h3").textContent).toBe("Balance Sheet Risk (Solvency II)");
    expect(slide.querySelector(".takeaway p").textContent).toBe("One catastrophe can sink an insurer. Solvency II requires capital to survive a 1-in-200-year year — reinsurance shares that load.");
    expect(slide.textContent).not.toContain("€86.5bn");
  });

  it("identifies the placement lead, followers and both directions of the exchange on slide 6", () => {
    const slide = document.querySelectorAll(".slide")[5];
    expect(slide.querySelector("h2").textContent).toBe("Insurance for the insurer.");
    expect(slide.querySelector(".kicker").textContent).toBe("Re-Insurance");
    expect([...slide.querySelectorAll(".flow-role")].map(role => role.textContent)).toEqual([
      "Cedent", "Works for the cedent", "Lead · 40% line",
    ]);
    expect(slide.querySelector(".followers-label").textContent).toBe("Followers");
    expect(slide.querySelector(".line-definition").textContent).toBe("line = each reinsurer's share of the risk");
    expect([...slide.querySelectorAll(".other-reinsurers strong")].map(line => line.textContent)).toEqual([
      "25% line", "20% line", "15% line",
    ]);
    expect(slide.querySelector(".reinsurer-card .you-are-here").textContent).toBe("You are here");
    expect([...slide.querySelectorAll(".flow-arrow")].map(arrow => [
      arrow.querySelector(".premium").textContent, arrow.querySelector(".cover").textContent,
    ])).toEqual([["premium →", "← cover"], ["premium →", "← cover"]]);
  });

  it("explains the offered layer prices without changing the chart on slide 8", () => {
    const slide = document.querySelectorAll(".slide")[7];
    expect(slide.querySelector("h2").textContent).toBe("The closer to the ground, the more often a layer gets wet.");
    expect(slide.querySelector(".kicker").textContent).toBe("Risk-based price");
    expect([...slide.querySelectorAll(".curve-bar b")].map(label => label.textContent)).toEqual(["30%", "13%", "6%", "2.8%"]);
    expect(slide.querySelector(".price-caption").textContent).toBe("30% = €30 a year for every €100 of cover");
    expect([...slide.querySelectorAll(".price-row")].map(row => [
      row.querySelector("strong").textContent, row.querySelector("span").textContent,
    ])).toEqual([
      ["Layer 1 — €15m of cover, €4.5m a year", "hit often, priced high"],
      ["Layer 4 — €90m of cover, €2.52m a year", "hit rarely, priced low"],
    ]);
    expect(slide.querySelector(".takeaway h3").textContent).toBe("Offered price is not always the right price");
    expect(slide.querySelector(".takeaway p").textContent).toBe("Atlas calculates 31.7% for Layer 1 against 30% offered — about €250k a year short. It flags this; the underwriter decides.");
    expect(slide.querySelector(".pricing-copy > h3, .pricing-copy > p")).toBeNull();
  });

  it("shows the short deadline, FINMA and a distinct re-keying icon on slide 9", () => {
    const slide = document.querySelectorAll(".slide")[8];
    expect(slide.querySelector("h2").textContent).toBe("4,000 treaties. Two renewal windows");
    expect(slide.querySelector(".kicker").textContent).toBe("The problem");
    expect(slide.querySelector(".renewal-date strong").textContent).toBe("1/1 1/7");
    expect(slide.querySelector(".renewal-date p").textContent).toBe("Most European treaties renew on 1 January; US and Pacific business mid-year.");
    expect([...slide.querySelectorAll(".challenge-row")].map(row => [
      row.querySelector("h3").textContent, row.querySelector("p").textContent,
      row.querySelector("use").getAttribute("href"),
    ])).toEqual([
      ["Messy submissions", "Slips, spreadsheets and model files in every format", "#i-doc"],
      ["Re-keying", "Figures copied by hand into pricing spreadsheets", "#i-copy"],
      ["Days, not weeks", "Underwriters spend roughly 60% of the renewal window on data wrangling rather than pricing judgement", "#i-storm"],
      ["Regulators ask why", "Every price and clause must be explainable (Solvency II, DORA, FINMA)", "#i-shield"],
    ]);
    expect(document.querySelector("#i-copy")).not.toBeNull();
    expect(slide.querySelector(".challenge-foot").textContent).toBe("Atlas Workbench gives the underwriter the evidence, not just the answer.");
  });

  it("ends the four-agent chain with an unnumbered human decision and always-on governance on slide 10", () => {
    const slide = document.querySelectorAll(".slide")[9];
    expect(slide.querySelector("h2").textContent).toBe("Five agents turn a broker submission into a decision.");
    expect(slide.querySelector(".kicker").textContent).toBe("Atlas Workbench");
    const cards = [...slide.querySelectorAll(".agents > .agent")];
    expect(cards).toHaveLength(5);
    expect(cards.slice(0, 4).map(card => [
      card.querySelector(".autonomy-pill").textContent, card.querySelector("h3").textContent,
      card.querySelector("p").textContent, card.querySelector("output").getAttribute("aria-label"),
    ])).toEqual([
      ["L4 · autonomous", "Intake", "Reads the slip and spreadsheets. Extracts treaty facts and flags missing evidence.", "Intake evidence"],
      ["L3 · escalates >10%", "Exposure Reconstruction", "Compares this year, prior years and catastrophe model views.", "Lower Saxony greenhouse exposure"],
      ["L2 · recommends", "Pricing", "Calculates technical rates and tests the broker's offered economics.", "Offered versus technical rate"],
      ["L3 · underwriter signs off", "Terms Drafting", "Assembles approved clauses and produces controlled wording.", "Drafted clauses"],
    ]);
    const human = cards[4];
    expect(human.querySelector(".agent-number")).toBeNull();
    expect(human.querySelector("use").getAttribute("href")).toBe("#i-user");
    expect(human.querySelector("h3").textContent).toBe("Underwriter decides");
    expect(human.querySelector("p").textContent).toBe("Reviews the evidence, accepts, counters or declines. Agents never bind.");
    expect([...human.querySelectorAll(".decision-chips span")].map(chip => chip.textContent)).toEqual(["Accept", "Counter", "Decline"]);
    expect(slide.querySelector(".governance-band .autonomy-pill").textContent).toBe("L4 · continuous");
    expect(slide.querySelectorAll(".governance-trail [aria-label]")).toHaveLength(5);
    expect(slide.querySelector(".governance-band h3").textContent).toBe("Governance");
    expect(slide.querySelector(".governance-band p").textContent).toBe("Checks every step: where each number came from, who may approve what, and keeps the audit trail. Always on.");
  });

  describe("tower builds", () => {
    let slide;
    let builds;
    const structure = [
      ["Weserstein", "Weserstein pays the first €15m of every event", "Retention €15m"],
      ["Layer 1", "€15m – €30m", "€15m xs €15m"],
      ["Layer 2", "€30m – €60m", "€30m xs €30m"],
      ["Layer 3", "€60m – €120m", "€60m xs €60m"],
      ["Layer 4", "€120m – €210m", "€90m xs €120m"],
    ];
    const rows = () => [...slide.querySelectorAll(".brick")].reverse().map(layer => [
      layer.querySelector("b").textContent, layer.querySelector("span").textContent,
      layer.querySelector("strong").textContent,
    ]);
    beforeEach(() => {
      slide = document.getElementById("lossTower");
      dom.window.eval(document.getElementById("presentation-effects").textContent);
      builds = dom.window.createTowerBuilds(slide);
    });

    it("opens the merged slide at slide 7 with the cover structure, not a loss or total-protection panel", () => {
      builds.enter();
      expect(document.querySelectorAll(".slide")[6]).toBe(slide);
      expect(document.querySelectorAll(".slide")[7].dataset.title).toBe("Why price varies");
      expect(slide.querySelector("h2").textContent).toBe("The tower decides who pays.");
      expect(slide.querySelector(".kicker").textContent).toBe("Re-Insurance Tower");
      expect(slide.querySelector(".tower-total strong").textContent).toBe("€195m");
      expect(slide.querySelector(".tower-total span").textContent).toBe("of reinsurance cover above a €15m retention");
      expect(rows()).toEqual(structure);
      expect(slide.querySelector(".tower-loss-note").hidden).toBe(true);
      expect([...slide.querySelectorAll(".brick")].every(layer => layer.style.getPropertyValue("--fill") === "0%")).toBe(true);
      expect(document.querySelector('[data-title="The layer stack"], [data-title="Hailstorm"], .layer-copy')).toBeNull();
      expect(slide.textContent).not.toContain("20,000");
    });

    it("allocates the €75m event bottom-up on the next build with only a quarter of Layer 3 used", () => {
      builds.enter();
      expect(builds.move(1)).toBe(true);
      expect(slide.dataset.buildStep).toBe("2");
      expect(slide.querySelector(".tower-total strong").textContent).toBe("€75m");
      expect(slide.querySelector(".tower-total span").textContent).toBe("one storm, total loss");
      expect(slide.querySelector(".tower-loss-note").hidden).toBe(false);
      expect(slide.querySelector(".tower-loss-note").textContent).toBe("Nordmarsch is paid as normal. Behind the scenes, the tower allocates the cost.");
      expect(rows()).toEqual([
        ["Weserstein", "Fully retained", "Retention €15m"], ["Layer 1", "Fully used", "€15m xs €15m"],
        ["Layer 2", "Fully used", "€30m xs €30m"], ["Layer 3", "Partly used", "€60m xs €60m"],
        ["Layer 4", "Not reached", "€90m xs €120m"],
      ]);
      expect([...slide.querySelectorAll(".brick")].reverse().map(layer => layer.style.getPropertyValue("--fill"))).toEqual([
        "100%", "100%", "100%", "25%", "0%",
      ]);
      expect(builds.move(1)).toBe(false);
    });

    it("restores the structure on back and enters the finished loss when returning from the following slide", () => {
      builds.enter();
      expect(builds.move(-1)).toBe(false);
      builds.move(1);
      expect(builds.move(-1)).toBe(true);
      expect(rows()).toEqual(structure);
      expect(slide.querySelector(".tower-total strong").textContent).toBe("€195m");
      expect(slide.querySelector(".tower-loss-note").hidden).toBe(true);
      expect(slide.classList.contains("loss-running")).toBe(false);
      builds.enter(true);
      expect(slide.dataset.buildStep).toBe("2");
      expect(slide.querySelector(".l3").style.getPropertyValue("--fill")).toBe("25%");
      expect(slide.classList.contains("loss-running")).toBe(false);
      builds.enter();
      expect(rows()).toEqual(structure);
      expect(builds.move(1)).toBe(true);
      expect(slide.classList.contains("loss-running")).toBe(true);
    });
  });

  describe("chain of promises", () => {
    let dom;
    let document;
    let slide;
    let motion;
    let animate;

    beforeEach(() => {
      dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true });
      document = dom.window.document;
      slide = document.getElementById("chainPromises");
      motion = new dom.window.EventTarget();
      motion.matches = false;
      dom.window.matchMedia = () => motion;
      animate = vi.fn(() => ({ cancel: vi.fn() }));
      dom.window.HTMLElement.prototype.animate = animate;
      dom.window.eval(document.getElementById("presentation-effects").textContent);
    });
    afterEach(() => dom.window.close());

    it("merges only the two personas into slide 4 with the exact retained quotes", () => {
      const slides = [...document.querySelectorAll(".slide")];
      expect(slides).toHaveLength(24);
      expect(slides[3]).toBe(slide);
      expect(slides[4].classList.contains("accumulation-slide")).toBe(true);
      expect(slides[14].dataset.title).toBe("Solution Architecture");
      expect(slides[22].dataset.title).toBe("Questions");
      expect(slide.querySelector("h2").textContent).toBe("A chain of promises");
      expect(slide.querySelector(".lead")).toBeNull();
      expect([...slide.querySelectorAll(".lydia-quote p")].map(p => p.textContent)).toEqual([
        "“We grew fast this year. Our insurer needs to keep up with us.”",
        "“Weserstein knows our business.”",
      ]);
      expect(slide.querySelector("#wernerPromise blockquote").textContent).toBe("“Trust is our business.”");
      expect([...slide.querySelectorAll(".promise-person strong")].map(role => role.textContent)).toEqual([
        "Head of Risk", "CEO",
      ]);
      expect([...slide.querySelectorAll(".person-role")].map(company => company.textContent)).toEqual([
        "Nordmarsch Agrar eG", "Weserstein Versicherung AG",
      ]);
      expect(slide.querySelectorAll(".persona-note")).toHaveLength(1);
      expect(slide.lastElementChild.textContent).toBe("Fictitious companies and personas for demonstration");
      expect(slide.querySelector(".promise-person .persona-note")).toBeNull();
      expect(slide.textContent).not.toMatch(/Lydia|Werner|Fictitious persona for demonstration/);
      expect([...slide.querySelectorAll("img")].every(img => img.alt.length > 0)).toBe(true);
      expect([...slide.querySelectorAll("img")].map(img => img.alt).join(" ")).not.toMatch(/Lydia|Werner/);
      expect(document.querySelector(".slide .hail-layer, .slide .hail-quote")).toBeNull();
    });

    it("reveals the two persona builds forwards and backwards before allowing slide navigation", () => {
      const builds = dom.window.createPromiseBuilds(slide);
      const visibleSteps = () => [...slide.querySelectorAll(".revealed")].map(part => Number(part.dataset.promiseStep));
      builds.enter();
      expect(visibleSteps()).toEqual([1, 1, 1, 1]);
      for (const step of [2]) {
        expect(builds.move(1)).toBe(true);
        expect(slide.dataset.buildStep).toBe(String(step));
        expect(visibleSteps().every(value => value <= step)).toBe(true);
      }
      expect(slide.querySelector(".promise-connector").getAttribute("aria-hidden")).toBe("false");
      expect(builds.move(1)).toBe(false);
      for (const step of [1]) {
        expect(builds.move(-1)).toBe(true);
        expect(slide.dataset.buildStep).toBe(String(step));
        expect([...slide.querySelectorAll("[data-promise-step]")].every(part =>
          part.hasAttribute("inert") === (Number(part.dataset.promiseStep) > step)
        )).toBe(true);
      }
      expect(slide.querySelector(".trust-network").getAttribute("aria-hidden")).toBe("true");
      expect(builds.move(-1)).toBe(false);
      builds.enter(true);
      expect(slide.dataset.buildStep).toBe("2");
      builds.enter();
      expect(slide.dataset.buildStep).toBe("1");
    });

    it("cancels and removes hail on slide exit, and supports restart, stop and disposal", async () => {
      const quote = slide.querySelector(".lydia-quote");
      slide.classList.add("active");
      const hail = dom.window.createHailAnimation(quote).start();
      expect(quote.querySelectorAll(".hail-stone")).toHaveLength(24);
      const firstAnimations = animate.mock.results.map(result => result.value);
      slide.classList.remove("active");
      await Promise.resolve();
      expect(quote.querySelector(".hail-layer")).toBeNull();
      expect(firstAnimations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true);
      slide.classList.add("active");
      await Promise.resolve();
      expect(quote.querySelectorAll(".hail-stone")).toHaveLength(24);
      hail.stop();
      expect(quote.querySelector(".hail-layer")).toBeNull();
      hail.start();
      expect(quote.querySelectorAll(".hail-stone")).toHaveLength(24);
      hail.destroy();
      expect(quote.classList.contains("hail-quote")).toBe(false);
      expect(quote.querySelector(".hail-layer")).toBeNull();
      expect(() => hail.start()).toThrow("Cannot restart a destroyed hail animation.");
    });

    it("does not start hail under reduced motion and reacts to motion preference changes", () => {
      const quote = slide.querySelector(".lydia-quote");
      slide.classList.add("active");
      motion.matches = true;
      const hail = dom.window.createHailAnimation(quote).start();
      expect(animate).not.toHaveBeenCalled();
      motion.matches = false;
      motion.dispatchEvent(new dom.window.Event("change"));
      expect(quote.querySelectorAll(".hail-stone")).toHaveLength(24);
      motion.matches = true;
      motion.dispatchEvent(new dom.window.Event("change"));
      expect(quote.querySelector(".hail-layer")).toBeNull();
      hail.destroy();
      motion.matches = false;
      motion.dispatchEvent(new dom.window.Event("change"));
      expect(animate).toHaveBeenCalledTimes(24);
    });
  });
  afterEach(() => dom.window.close());

  it("renders the seven exact items as an unhighlighted ordered list without adding slides", () => {
    const slideCount = document.querySelectorAll(".slide").length;
    render();
    const agenda = document.getElementById("agenda");
    expect(agenda.querySelector("h2").textContent).toBe("Agenda");
    expect([...agenda.querySelectorAll("ol > li")].map(row => [
      row.querySelector(".agenda-number").textContent,
      row.querySelector("strong").textContent,
      row.querySelector("p").textContent,
    ])).toEqual(expectedItems);
    expect(agenda.querySelector(".featured, [aria-current]")).toBeNull();
    expect(document.querySelectorAll(".slide")).toHaveLength(slideCount);
  });

  it("uses the same content to highlight only a configured divider item", () => {
    const divider = addDivider("4");
    render();
    expect(divider.querySelectorAll("ol > li")).toHaveLength(7);
    expect(divider.querySelectorAll(".featured")).toHaveLength(1);
    expect(divider.querySelector(".featured strong").textContent).toBe("How it's built, and why");
    expect(divider.querySelector(".featured").getAttribute("aria-current")).toBe("step");
    expect(document.getElementById("agenda").querySelector(".featured")).toBeNull();
  });

  it.each(["-1", "7", "not-an-index", ""])("rejects an invalid divider index %j", (index) => {
    addDivider(index);
    expect(render).toThrow("Agenda active index must be an integer from 0 to 6.");
  });

  it("keeps the exact speaker notes in a comment, not visible slide text", () => {
    render();
    const agenda = document.getElementById("agenda");
    const notes = [...agenda.childNodes].find(node => node.nodeType === 8);
    expect(notes.data.trim()).toBe("Roles: CUO – items 02 to 04. CTO – item 05. CRO – items 04 to 06. CFO – items 06 and 07. Name each person's role as you go through the agenda. Business first: no reinsurance knowledge needed.");
    expect(agenda.textContent).not.toContain("Roles:");
  });
});

describe("standalone post-demo presentation", () => {
  let dom;
  let document;
  const renderPlaceholders = () => dom.window.eval(document.getElementById("placeholder-renderer").textContent);
  beforeEach(() => {
    dom = new JSDOM(html, { runScripts: "outside-only", url: "http://localhost/atlas-reinsurance-story.html" });
    document = dom.window.document;
    dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  });
  afterEach(() => dom.window.close());

  it("keeps the business impact and live demo ahead of the decision-authority section", () => {
    const benefits = document.getElementById("alpenkreuzBenefits");
    const demo = document.getElementById("liveDemo");
    expect(benefits.previousElementSibling.classList.contains("agents-slide")).toBe(true);
    expect(benefits.nextElementSibling).toBe(demo);
    expect(demo.nextElementSibling).toBe(document.getElementById("decisionAuthority"));
  });

  it("orders the post-demo section and excludes the recorded backup from the main count", () => {
    const main = [...document.querySelectorAll(".slide:not([data-backup])")];
    expect(main).toHaveLength(23);
    expect(main.slice(12).map(slide => slide.dataset.title)).toEqual([
      "Decision authority", "How it's built",
      "Solution Architecture", "Multi-region architecture",
      "Design choices, and what we rejected", "Security, threats and regulation", "Does it work?", "What it costs to run",
      "What it doesn't do yet, and when it will", "Recommendation", "Questions",
    ]);
    const backup = document.querySelector(".slide[data-backup]");
    expect(backup.dataset.title).toBe("Backup: recorded demo");
    expect(backup.previousElementSibling).toBe(main.at(-1));
    expect(document.querySelector("#closer .lead")).toBeNull();
    expect(document.querySelector("#closer .questions").textContent).toBe("Questions?");
    expect(document.querySelector("#closer .chain-card:last-child strong").textContent).toBe("Alpenkreuz Re");
  });

  it("places the multi-region architecture diagram as slide 16 after the solution architecture slide", () => {
    const slides = [...document.querySelectorAll(".slide:not([data-backup])")];
    const slide = slides[15];
    expect(slide.id).toBe("multiRegionArchitecture");
    expect(slide.dataset.title).toBe("Multi-region architecture");
    expect(slides[14].id).toBe("azureArchitecture");
    expect(slides[16].id).toBe("designChoices");
    expect(slide.querySelector(".multi-region-stage img").getAttribute("src"))
      .toBe("../public/images/atlas-multi-region-architecture.jpg");
    expect(slide.querySelector(".multi-region-stage img").getAttribute("alt")).toContain("Switzerland North");
  });

  it("keeps specified controls explicit and retains placeholders only for open assurances", () => {
    renderPlaceholders();
    const placeholders = [...document.querySelectorAll("atlas-placeholder")];
    expect(placeholders.length).toBeGreaterThan(0);
    for (const placeholder of placeholders) {
      expect(placeholder.querySelector(".tbc-tag").textContent).toBe("TBC");
      expect(placeholder.lastChild.textContent).toBe(`[TBC: ${placeholder.getAttribute("label")}]`);
    }
    const authority = document.getElementById("decisionAuthority");
    const rows = [...authority.querySelectorAll("tbody tr")];
    expect(rows).toHaveLength(6);
    expect(rows[0].children[2].textContent).toContain("below 0.9 confidence (GOV-009)");
    expect(rows[3].children[2].textContent).toContain("governance is GREEN (GOV-011)");
    expect(rows[3].lastElementChild.textContent).toContain("quoted below 0.95 × technical");
    expect(rows[3].querySelector(".authority-four-eyes").textContent).toBe("four-eyes (senior underwriter)");
    expect([...authority.querySelectorAll(".authority-never")].map(node => node.textContent)).toEqual(["never", "never"]);
    expect(rows[5].textContent).toContain("brief only");
    expect(rows[5].textContent).toContain("no approvals from the car");
    expect(authority.querySelector(".post-note").textContent).toBe(
      "Enforced by the API and Microsoft Entra ID roles, not the screen. Agents can't run on an unapproved prompt version (GOV-002). Every decision records who, when and why.",
    );
    expect(document.getElementById("decisionRelease")).toBeNull();
    expect(authority.querySelector(".speaker-notes").textContent).toContain("The API enforces the release gate.");
    expect(document.querySelector("#simpleArchitecture .infrastructure-band").textContent).toContain("Repository: Sweden Central");
    for (const id of ["decisionAuthority", "simpleArchitecture", "azureArchitecture", "designChoices", "trustControls", "evaluation", "recommendation"]) {
      expect(document.getElementById(id).querySelector("atlas-placeholder"), id).toBeNull();
    }
    expect(document.getElementById("trustControls").textContent).toContain("Entra ID SSO and role-based access.");
    expect(document.getElementById("trustControls").textContent).toContain("Malicious files");
    expect(document.getElementById("trustControls").textContent).toContain("Azure Defender for Storage (malware scanning).");
    expect(document.getElementById("trustControls").textContent).toContain("Decision and data residency in Switzerland.");
    expect(document.getElementById("trustControls").textContent).toContain("AI decision auditability, Responsible AI principles.");
  });

  it("requests the July 2027 pilot with explicit targets and three measurable success criteria", () => {
    const recommendation = document.getElementById("recommendation");
    expect(recommendation.querySelector(".recommendation-line").textContent).toBe(
      "Approve a 90-day pilot of Atlas Workbench for the 1 July 2027 US and Europe Cat renewals.",
    );
    expect([...recommendation.querySelectorAll(".post-tile strong")].map(metric => metric.textContent)).toEqual([
      "~€250k a year", "8 hours per treaty", "100% of decisions",
    ]);
    expect([...recommendation.querySelectorAll(".post-tile p")].slice(1).every(note => note.textContent.startsWith("Pilot target"))).toBe(true);
    expect([...recommendation.querySelectorAll(".pilot-criteria li")].map(criterion => criterion.textContent)).toEqual([
      "End-to-end treaty processing time per treaty: save 8 hours against the current-process baseline.",
      "Number of submissions quoted: at least 25% more than the baseline over a comparable renewal period.",
      "Every decision is auditable end to end, with recorded evidence and reasoning.",
    ]);
  });

  it("inventories every placeholder by slide in local development, including diagram notes and backup", () => {
    dom.reconfigure({ url: "file:///atlas-reinsurance-story.html?placeholders=1" });
    renderPlaceholders();
    const inventory = document.querySelector(".placeholder-inventory");
    expect(inventory.hasAttribute("open")).toBe(true);
    const expected = [...document.querySelectorAll(".slide")].filter(slide => slide.querySelector("atlas-placeholder"));
    expect([...inventory.querySelectorAll("h3")].map(heading => heading.textContent)).toEqual(expected.map(slide => slide.dataset.title));
    expect([...inventory.querySelectorAll("li")].map(item => item.textContent)).toEqual(
      [...document.querySelectorAll(".slide atlas-placeholder")].map(placeholder => placeholder.getAttribute("label")),
    );
    inventory.querySelector("button").click();
    expect(inventory.hasAttribute("open")).toBe(false);
  });

  it.each([
    ["https://atlas.example/presentation?placeholders=1", undefined],
    ["http://localhost/?placeholders=1", "false"],
  ])("does not expose the development inventory at %s with deployment flag %s", (url, flag) => {
    dom.reconfigure({ url });
    if (flag) document.documentElement.dataset.development = flag;
    renderPlaceholders();
    expect(document.querySelector(".placeholder-inventory")).toBeNull();
    expect(document.querySelector("atlas-placeholder").dataset.rendered).toBe("true");
  });

  it("presents repeatability results to executives without engineering jargon", () => {
    const evaluation = document.getElementById("evaluation");
    expect(evaluation.querySelector(".slide-head .kicker").textContent).toBe("Evaluation");
    expect(evaluation.querySelector("h2").textContent).toBe("Does it work?");
    expect(evaluation.querySelector(".slide-subtitle").textContent).toBe(
      "Same treaty in, same answer out — every time. Calculations are deterministic; the AI model writes the narrative only.",
    );
    expect([...evaluation.querySelectorAll(".post-tile")].map(card => [
      card.querySelector("h3").textContent,
      card.querySelector("strong").textContent,
      card.querySelector("p").textContent,
    ])).toEqual([
      ["Intake & exposure", "Live", "Validated end-to-end through live email runs. Automated scoring next."],
      ["Pricing", "3/3 match", "Layer 1 technical rate 31.65% — matches the expected result. All three pricing checks passed."],
      ["Terms", "1/1 match", "The full draft terms match the reference draft."],
      ["Governance", "1/1 match", "Re-running the governance checks gives the same result as the reference."],
    ]);
    expect(evaluation.querySelector(".evaluation-scope").textContent).toBe(
      "Scope: one reference treaty (Weserstein Agri 2027), five checks passed. Next: historical treaties in shadow mode, Jan–Feb 2027.",
    );
    expect(evaluation.querySelector(".evaluation-scope strong").textContent).toBe("Next:");
    expect(evaluation.textContent).not.toMatch(/golden runner|replay|TermsDraft|comparison groups/i);
    expect(evaluation.querySelectorAll(".post-tile strong")).toHaveLength(4);
    expect(evaluation.querySelectorAll(".speaker-notes")).toHaveLength(1);
    expect(evaluation.querySelector(".speaker-notes").textContent).toContain("same price, terms and governance outcome");
    const style = document.querySelector("style").textContent;
    expect(style).toContain(".evaluation-slide .post-tile strong { margin-bottom: 10px; font-size: 34px; color: var(--lime); }");
    expect(style).toContain(".evaluation-slide .post-body { align-content: start; gap: 16px; }");
    expect(evaluation.querySelector("atlas-placeholder, pre")).toBeNull();
    expect(document.getElementById("recommendation").textContent).toContain("not realised savings");
  });

  it("replaces the operations placeholders with a complete FinOps slide", () => {
    const slide = document.getElementById("operations");
    expect(slide.dataset.title).toBe("What it costs to run");
    expect(slide.querySelector(".kicker").textContent).toBe("FinOps");
    expect(slide.querySelector("h2").textContent).toBe("What it costs to run.");
    expect(slide.querySelector(".slide-subtitle").textContent).toBe(
      "About €6 per treaty, of which 12 cents is AI. The maths is code; the model only writes the explanation.",
    );
    expect([...slide.querySelectorAll(".finops-kpi")].map(tile => [
      tile.querySelector("strong").textContent,
      tile.querySelector("h3").textContent,
      tile.querySelector("p").textContent,
    ])).toEqual([
      ["€80k", "Pilot build (one-off)", "4-month pilot, Jan–Apr 2027 · plus ~€7.7k run cost = ~€88k total"],
      ["€1,927 / month", "Platform run-rate", "One production environment · ~€23k a year"],
      ["€5.78", "Per treaty", "€5.66 platform + €0.12 AI model · at 4,000 treaties a year"],
    ]);
    expect(slide.querySelectorAll(".finops-bar-row")).toHaveLength(6);
    expect([...slide.querySelectorAll(".finops-bar-value")].map(value => value.textContent)).toEqual([
      "€616 · 32%", "€223 · 12%", "€205 · 11%", "€193 · 10%", "€170 · 9%", "€519 · 27%",
    ]);
    expect(slide.querySelectorAll(".finops-levers li")).toHaveLength(5);
    expect(slide.querySelector(".finops-value").textContent).toBe(
      "Year 1 (build + 12 months run): ~€103k. That is under 0.05% of the CHF 200–400m value case.",
    );
    expect([...slide.querySelectorAll(".finops-value strong")].map(node => node.textContent)).toEqual(["~€103k.", "under 0.05%"]);
    expect(slide.querySelector(".finops-footnote").textContent).toContain("GPT-6.1 Sol Data Zone");
    expect(slide.querySelector(".speaker-notes").textContent).toContain("The headline is that cost is not the risk.");
    expect(slide.querySelector("atlas-placeholder, .tbc-tag")).toBeNull();
    expect(document.querySelector('[data-title="Running it: operations and cost"]')).toBeNull();
  });

  it("rebuilds known gaps as a compact seven-row roadmap without visible placeholders", () => {
    const slide = document.getElementById("knownGaps");
    expect(slide.dataset.title).toBe("What it doesn't do yet, and when it will");
    expect(slide.querySelector(".kicker").textContent).toBe("Known gaps");
    expect(slide.querySelector("h2").textContent).toBe("What it doesn't do yet, and when it will.");
    expect([...slide.querySelectorAll("thead th")].map(cell => cell.textContent)).toEqual([
      "Gap today", "What we'll do", "When",
    ]);
    expect([...slide.querySelectorAll("tbody tr")].map(row => [...row.children].map(cell => cell.textContent))).toEqual([
      ["Email pickup checks the mailbox every minute", "Switch to instant mailbox notifications", "Pilot month 1"],
      ["Runs in a single Azure region", "Standby region with Service Bus geo-replication and Cosmos DB second region", "Before go-live"],
      ["AI processing stays in the EU Data Zone; Swiss-only processing not yet confirmed", "Confirm the data-residency option with Legal and Compliance", "Before go-live"],
      ["Automated accuracy scoring covers one reference treaty", "Score all five agents on ~20 historical treaties in shadow mode", "Pilot months 1–2"],
      ["Demo uses seeded data, not live cat-model and policy-admin feeds", "Connect the cat-model vendor output and the policy administration system", "Pilot months 1–2"],
      ["Not yet penetration tested", "Independent penetration test", "Before go-live"],
      ["AI cost not yet tracked per treaty", "Tag every model call with the treaty ID", "Pilot month 1"],
    ]);
    expect(slide.querySelectorAll(".gap-when:not(.before-live)")).toHaveLength(4);
    expect(slide.querySelectorAll(".gap-when.before-live")).toHaveLength(3);
    expect(slide.querySelector(".gaps-footer").textContent).toBe("Drive mode is read-only by design: it briefs, it never decides.");
    expect(slide.querySelector(".speaker-notes").textContent).toContain("None of them blocks the pilot");
    expect(slide.querySelector("atlas-placeholder, .tbc-tag")).toBeNull();
    expect(slide.innerText ?? slide.textContent).not.toMatch(/\bTBC\b|golden treaty|polling|change notifications/i);
  });

  it("labels only Nordmarsch in the customer network and navigates builds and the uncounted backup", () => {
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
    const network = document.getElementById("trustCompanies");
    expect(network.querySelectorAll(".trust-company image")).toHaveLength(14);
    expect(network.querySelectorAll("text")).toHaveLength(1);
    expect(network.querySelector("#nordmarschCustomer text").textContent).toBe("NordmarschAgrar eG");
    expect(network.querySelector(".trust-company:not(.featured) text")).toBeNull();
    expect(document.querySelector(".trust-centre text").textContent).toBe("WesersteinVersicherung AG");
    const dots = document.getElementById("dots");
    const count = document.getElementById("slideCount");
    const next = document.getElementById("next");
    const prev = document.getElementById("prev");
    dots.children[6].click();
    next.click();
    expect(document.getElementById("lossTower").dataset.buildStep).toBe("2");
    expect(count.textContent).toBe("07 / 23");
    next.click();
    expect(count.textContent).toBe("08 / 23");
    prev.click();
    expect(document.getElementById("lossTower").dataset.buildStep).toBe("2");
    prev.click();
    expect(document.getElementById("lossTower").dataset.buildStep).toBe("1");
    dots.lastElementChild.click();
    expect(count.textContent).toBe("23 / 23");
    next.click();
    expect(document.querySelector(".slide.active").id).toBe("recordedDemo");
    expect(count.textContent).toBe("Backup");
    expect(dots.children).toHaveLength(23);
    expect(document.getElementById("progressBar").style.width).toBe("100%");
    prev.click();
    expect(document.querySelector(".slide.active").id).toBe("closer");
    expect(count.textContent).toBe("23 / 23");
  });

  it("keeps the slide 13 authority diagram prominent beside its decision table", () => {
    const style = document.querySelector("style").textContent;
    expect(style).toContain("grid-template-columns: 230px minmax(0,1fr)");
    expect(style).toContain("width: min(100%, 230px)");
    expect(style).toContain("width: 126px; height: 126px");
    expect(document.querySelector("#decisionAuthority .authority-layout > .decision-ring")).not.toBeNull();
    expect(document.querySelector("#decisionAuthority .authority-table")).not.toBeNull();
  });

  it("redacts deployment resource names from the presentation architecture diagram", () => {
    expect(architectureSvg).toContain(">Container Registry</text>");
    for (const resourceName of ["acratlasce7a58d1", "appi-atlas-ce7a58d1", "law-atlas-ce7a58d1"]) {
      expect(architectureSvg).not.toMatch(new RegExp(`<text[^>]*>${resourceName}</text>`));
    }
    for (const clip of [324, 325, 356, 358, 360, 372, 374, 376]) {
      expect(architectureSvg).toContain(`g[clip-path="url(#clip_${clip})"]`);
    }
    expect(architectureSvg).not.toContain(">Container Registry / Standard</text>");
  });
});
