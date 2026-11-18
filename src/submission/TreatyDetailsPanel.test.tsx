import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SubmissionFooter } from "./SubmissionFooter";
import { TreatyDetailsPanel } from "./TreatyDetailsPanel";
import type { TreatyDetails, TreatyFieldExtractions } from "./types";

const details: TreatyDetails = {
  cedent: "Rheinland Mutual Versicherung AG",
  broker: "Meridian Re Brokers Ltd",
  umr: "B9999MRB2701234",
  lineOfBusiness: "Property Cat",
  inceptionDate: "2027-01-01",
  quoteDeadline: "2026-12-01",
  assignedUnderwriter: "Sofia Weber",
};

const fieldExtractions: TreatyFieldExtractions = {
  cedent: {
    sourceFile: "Sample Broker Slip.docx",
    sourceLocator: "Section 1: Risk Details",
    extractedText: "Rheinland Mutual Versicherung AG",
    confidence: 0.97,
    conflict: false,
    originalValue: "Rheinland Mutual Versicherung AG",
    state: "ai",
  },
  broker: {
    sourceFile: "Sample Broker Slip.docx",
    sourceLocator: "Section 1: Risk Details",
    extractedText: "Meridian Re Brokers Ltd",
    confidence: 0.81,
    conflict: false,
    originalValue: "Meridian Re Brokers Ltd",
    state: "ai",
  },
  umr: {
    sourceFile: "Sample Broker Slip.docx",
    sourceLocator: "Section 1: Risk Details",
    extractedText: "B9999MRB2701234",
    confidence: 0.96,
    conflict: true,
    originalValue: "B9999MRB2701234",
    state: "ai",
  },
  inceptionDate: {
    sourceFile: "Sample Broker Slip.docx",
    sourceLocator: "Section 1: Risk Details",
    extractedText: "12 months at 1 January 2027",
    confidence: 0.98,
    conflict: false,
    originalValue: "2027-01-01",
    state: "edited",
  },
};

describe("TreatyDetailsPanel", () => {
  const containers: HTMLDivElement[] = [];

  afterEach(() => {
    containers.splice(0).forEach((container) => container.remove());
  });

  it("summarizes AI extraction and renders meaningful field states", async () => {
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);
    const onChange = vi.fn();

    await act(async () => {
      root.render(
        <TreatyDetailsPanel
          details={details}
          fieldExtractions={fieldExtractions}
          saving={false}
          confirming={false}
          extractionRunning={false}
          onChange={onChange}
          onConfirm={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain(
      "4 fields auto-filled from Sample Broker Slip.docx",
    );
    expect(
      container.querySelector('[aria-label="Cedent AI extraction details"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[aria-label="Broker AI extraction details"]')
        ?.textContent,
    ).toContain("Check");
    expect(
      container.querySelector(
        '[aria-label="Unique Market Reference (UMR) AI extraction details"]',
      )?.textContent,
    ).toContain("Check");
    expect(
      container.querySelector(
        '[aria-label="Inception date was edited after AI extraction"]',
      )?.textContent,
    ).toContain("Edited");
    expect(container.textContent).toContain("12 months at 1 January 2027");
    expect(
      container.querySelector(
        '[aria-label^="Assigned underwriter"][aria-label$="extraction details"]',
      ),
    ).toBeNull();
    expect(
      container
        .querySelector("#treaty-broker")
        ?.parentElement?.classList.contains("needs-check"),
    ).toBe(true);

    const cedentInput =
      container.querySelector<HTMLInputElement>("#treaty-cedent")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(cedentInput, "Edited cedent");
      cedentInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith("cedent", "Edited cedent");
    expect(container.querySelector("header")?.textContent).not.toContain(
      "Draft saved",
    );
    const footer = container.querySelector(".treaty-details-footer");
    expect(footer?.textContent).toContain(
      "4 fields auto-filled by AI · check before confirming",
    );
    const confirmButton = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.includes("Confirm details"),
    );
    expect(confirmButton?.parentElement).toBe(footer);
    expect(confirmButton?.classList.contains("primary")).toBe(true);
    expect(
      confirmButton?.querySelector("svg")?.classList.contains("lucide-check"),
    ).toBe(true);
    expect(
      container.querySelector(".treaty-details-body .treaty-details-footer"),
    ).toBeNull();

    await act(async () => root.unmount());
  });

  it("shows a compact confirmed summary and allows editing", async () => {
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <TreatyDetailsPanel
          details={details}
          fieldExtractions={fieldExtractions}
          saving={false}
          confirming={false}
          extractionRunning={false}
          referenceId="SUB-1"
          artifactId="intake-immutable"
          confirmation={{
            by: "Sofia Weber",
            at: "2026-11-08T08:30:00Z",
            fieldsAiFilled: ["cedent", "broker", "umr"],
            fieldsEdited: ["inceptionDate"],
          }}
          onChange={vi.fn()}
          onConfirm={vi.fn()}
        />,
      );
    });

    const footer = container.querySelector(".treaty-details-footer");
    expect(footer?.textContent).toMatch(
      /Confirmed by Sofia Weber · \d{2}:\d{2}/,
    );
    expect(footer?.textContent).toContain("Edit");
    expect(container.querySelector("header")?.textContent).not.toContain("Edit");
    expect(container.querySelector(".treaty-form")).toBeNull();
    expect(container.querySelector('[aria-label="Source for Unique Market Reference (UMR)"]')?.textContent).toBe(details.umr);
    expect(container.querySelector('[aria-label="Source for Inception date"]')?.textContent).toBe("1 Jan 2027");
    expect(container.querySelector('[aria-label="Source for Quote deadline"]')?.textContent).toBe("1 Dec 2026");

    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent === "Edit")
        ?.click();
    });
    expect(container.querySelector(".treaty-form")).not.toBeNull();
    expect(container.querySelector(".intake-snapshot-evidence")?.textContent).toContain("not unsaved inputs");
    expect(container.querySelector(".treaty-form .value-source")).toBeNull();

    await act(async () => root.unmount());
  });

  it("labels the primary action as Start underwriting", async () => {
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <SubmissionFooter
          satisfiedCount={4}
          submitEnabled
          saving={false}
          submitting={false}
          detailsConfirmed
          onSave={vi.fn()}
          onSubmit={vi.fn()}
        />,
      );
    });

    const action = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("Start underwriting"),
    );
    expect(action).toBeDefined();
    expect(action?.disabled).toBe(false);
    expect(container.textContent).toContain("Treaty details confirmed");

    await act(async () => root.unmount());
  });
});
