import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoUsers } from "../auth";
import { NewSubmissionPage } from "./NewSubmissionPage";

let id = 0;
Object.defineProperty(globalThis, "crypto", {
  configurable: true,
  value: {
    randomUUID: () => `test-${++id}`,
    subtle: {
      digest: async () => new Uint8Array(32).buffer,
    },
  },
});

if (!File.prototype.arrayBuffer) {
  File.prototype.arrayBuffer = async () => new ArrayBuffer(0);
}

async function waitFor(assertion: () => void, timeout = 2000) {
  const started = Date.now();
  while (true) {
    try {
      assertion();
      return;
    } catch (error) {
      if (Date.now() - started > timeout) throw error;
      await act(async () => {
        await new Promise((resolve) => window.setTimeout(resolve, 10));
      });
    }
  }
}

describe("NewSubmissionPage", () => {
  const containers: HTMLDivElement[] = [];

  afterEach(() => {
    containers.splice(0).forEach((container) => container.remove());
  });

  it("classifies the four demo files, shows final states and auto-fills treaty fields", async () => {
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <NewSubmissionPage
          currentUser={demoUsers[0]}
          onCancel={vi.fn()}
          onDirtyChange={vi.fn()}
          onSubmitted={vi.fn()}
        />,
      );
    });

    const files = [
      new File(["slip"], "Sample Broker Slip - Property Catastrophe XoL Treaty 2027.docx"),
      new File(["exposure"], "Rheinland Mutual 2027 - Exposure Schedule.xlsx"),
      new File(["loss"], "Rheinland Mutual 2027 - Cat Loss Triangles.xlsx"),
      new File(["models"], "Rheinland Mutual 2027 - Cat Model Outputs.xlsx"),
    ];
    const dropZone = container.querySelector(
      '[aria-label="Upload the whole broker bundle"]',
    );
    expect(dropZone).not.toBeNull();
    const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: { files },
    });

    await act(async () => {
      dropZone!.dispatchEvent(dropEvent);
    });

    await waitFor(() => {
      expect(container.querySelectorAll(".state-ready")).toHaveLength(1);
      expect(container.querySelectorAll(".state-needs_review")).toHaveLength(3);
    });

    const inputs = Array.from(
      container.querySelectorAll<HTMLInputElement>(".treaty-form input"),
    );
    expect(inputs[0].value).toBe("Rheinland Mutual Versicherung AG");
    expect(inputs[1].value).toBe("Meridian Re Brokers Ltd");
    expect(inputs[2].value).toBe("B9999MRB2701234");
    expect(inputs[3].value).toBe("2027-01-01");
    expect(inputs[4].value).toBe("2026-12-01");
    expect(container.querySelectorAll(".treaty-form em")).toHaveLength(6);

    await act(async () => root.unmount());
  });
});
