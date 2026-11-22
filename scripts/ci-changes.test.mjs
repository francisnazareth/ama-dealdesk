// @vitest-environment node
import { describe, expect, it } from "vitest";
import { releasePlan, validateReleasePlan } from "./ci-changes.mjs";

const previous = "a".repeat(40);
const current = "b".repeat(40);
const baseline = releasePlan(null, previous);

describe("change-aware releases", () => {
  it("builds only the web artifact for Workbench changes and reuses released images", () => {
    const plan = releasePlan(["src/drive/DrivePage.tsx", "audio/music.mp3", "README.md"], current, baseline);
    expect(plan).toMatchObject({ node: true, web: true, frontend_only: true, intake: false, orchestrator: false, reference: false, deploy: true });
    expect(plan.images).toEqual(baseline.images);
  });

  it("does not mistake runtime JSON shared with the server for frontend-only source", () => {
    expect(releasePlan(["src/underwriters.json"], current, baseline)).toMatchObject({ web: true, frontend_only: false });
  });

  it.each([
    ["services/submission-intake/src/submission_intake/main.py", "intake"],
    ["services/orchestrator/src/orchestrator/main.py", "orchestrator"],
  ])("validates and rebuilds only the affected Python component: %s", (path, component) => {
    const plan = releasePlan([path], current, baseline);
    expect(plan).toMatchObject({ node: false, web: false, reference: false, deploy: true, [component]: true });
    expect(plan.images[component]).toContain(current);
    expect(plan.images.reference).toBe(baseline.images.reference);
  });

  it("includes earlier unreleased changes in a later frontend release", () => {
    const plan = releasePlan(["services/orchestrator/src/orchestrator/main.py", "src/App.tsx"], current, baseline);
    expect(plan).toMatchObject({ orchestrator: true, web: true, frontend_only: false });
  });

  it.each(["contracts/schemas/v1.0.0/intake-result.json", ".github/workflows/ci.yml", "unrecognized-runtime-input"])(
    "fails closed to a full build for shared or unknown inputs: %s", path => {
      expect(releasePlan([path], current, baseline)).toMatchObject({ node: true, web: true, intake: true, orchestrator: true, reference: true });
    },
  );

  it("rebuilds the reference and orchestrator images when immutable seed inputs change", () => {
    expect(releasePlan(["model-governance-seed/85_governance_policies.json"], current, baseline))
      .toMatchObject({ web: true, orchestrator: true, reference: true, intake: false });
  });

  it("rebuilds the reference image when its approved seed migration changes", () => {
    expect(releasePlan(["appsettings/reference-seed-migrations.v2026.11.json"], current, baseline))
      .toMatchObject({ node: true, web: true, reference: true, intake: false, orchestrator: false, frontend_only: false });
  });

  it("does not ignore Markdown runtime prompts inside a Python service", () => {
    expect(releasePlan(["services/orchestrator/src/orchestrator/prompts/agent.md"], current, baseline))
      .toMatchObject({ orchestrator: true, deploy: true });
  });

  it("does not deploy documentation or infrastructure-only changes", () => {
    expect(releasePlan(["README.md", ".azure/deployment-plan.md"], current, baseline))
      .toMatchObject({ node: false, deploy: false });
    expect(releasePlan(["infra/main.bicep"], current, baseline))
      .toMatchObject({ node: true, infra: true, deploy: false });
  });

  it.each([
    "docs/atlas-reinsurance-story.html", "docs/atlas-reinsurance-story.test.mjs",
    "docs/atlas-azure-solution-architecture.svg", "docs/microsoft-logo.png",
    "videos/nordmarsch_with_music.mp4",
  ])("releases presentation updates as web runtime changes, not documentation: %s", path => {
    expect(releasePlan([path], current, baseline))
      .toMatchObject({ node: true, web: true, frontend_only: false, intake: false, orchestrator: false, reference: false, deploy: true });
  });

  it("continues to ignore unpublished documents and editable architecture decks", () => {
    expect(releasePlan(["docs/architecture.md", "docs/rg-ama-2027-architecture-editable.pptx"], current, baseline))
      .toMatchObject({ node: false, web: false, deploy: false });
  });

  it("performs a full build when there is no compatible successful release baseline", () => {
    expect(releasePlan(null, current)).toMatchObject({ web: true, intake: true, orchestrator: true, reference: true });
  });

  it("rejects mismatched commit provenance and untrusted or mutable image references", () => {
    expect(() => validateReleasePlan(baseline, current)).toThrow("successful CI commit");
    const plan = releasePlan(["src/App.tsx"], current, baseline);
    expect(() => validateReleasePlan({ ...plan, images: { ...plan.images, intake: "other.example/intake:latest" } }, current))
      .toThrow("invalid intake image");
    expect(() => validateReleasePlan({ ...plan, deploy: false }, current)).toThrow("inconsistent");
    expect(validateReleasePlan(plan, current)).toBe(plan);
  });
});
