import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderBrokerQueryBody, type BrokerQueryDraft, type BrokerQueryOutlookDraft,
} from "../../server/broker-query-template.mjs";
import { BrokerQueryDialog } from "./BrokerQueryDialog";
import { BrokerQueryClientError, type BrokerQueryClient } from "./brokerQueryService";

const template = {
  to: "alex@example.test", cc: "", subject: "Treaty information requests",
  opening: "Dear Alex,\n\nPlease provide the following:",
  closing: "Kind regards,\nSigned-in User\nConfigured Re",
  responseBy: "2026-12-09", dateNotice: "",
};
const issues: BrokerQueryDraft["issues"] = [
  { id: "loss", title: "Loss history", category: "ask_broker", question: "Please provide loss history.", sourceWarningIds: ["a", "b"] },
  { id: "location", title: "Location data", category: "ask_broker", question: "Please provide location coordinates.", sourceWarningIds: ["c"] },
  { id: "pricing", title: "Pricing threshold", category: "underwriter_judgement", sourceWarningIds: ["d"] },
];
const draft: BrokerQueryDraft = {
  warningsHash: "warnings-hash", template, issues,
  warnings: ["a", "b", "c", "d"].map(id => ({
    id, fileName: `${id}.xlsx`, severity: "warning", text: `Original warning ${id}`,
  })),
  body: renderBrokerQueryBody(template, issues),
  graph: { available: false, reason: "No delegated Outlook token is available." }, notice: "",
};

let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mount(result = draft, overrides: Partial<BrokerQueryClient> = {}) {
  const client = {
    draft: vi.fn(async () => result),
    createOutlookDraft: vi.fn(async () => ({ id: "message", webLink: "https://outlook.office.com/mail/drafts/id/message" })),
    recordCopy: vi.fn(async () => {}),
    ...overrides,
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<BrokerQueryDialog submissionId="SUB-test" onClose={vi.fn()} client={client} />);
  });
  return client;
}

function button(text: string) {
  const result = [...container.querySelectorAll("button")].find(item => (item.getAttribute("aria-label") ?? item.textContent) === text);
  if (!result) throw new Error(`Missing button: ${text}`);
  return result;
}

describe("BrokerQueryDialog", () => {
  it("puts the first-ten wording only in the email and excludes remaining warnings", async () => {
    const issues = Array.from({ length: 10 }, (_, index) => ({
      id: `issue-${index}`, title: `Intake warning ${index + 1}`,
      category: "ask_broker" as const, question: `Please clarify warning ${index + 1}.`,
      sourceWarningIds: [`warning-${index}`],
    }));
    const partialTemplate = { ...template, partialList: true };
    const client = await mount({
      ...draft, issues, template: partialTemplate, body: renderBrokerQueryBody(partialTemplate, issues),
      warnings: Array.from({ length: 29 }, (_, index) => ({
        id: `warning-${index}`, text: `Intake warning ${index + 1}`, fileName: `source-${index}.xlsx`, severity: "warning",
      })),
    });
    const checkboxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(10);
    expect([...container.querySelectorAll(".broker-query-notice")].some(notice => notice.textContent?.includes("first 10"))).toBe(false);
    expect(container.querySelector("textarea")!.value).toContain("These are the first 10 items that I would like to be addressed.");
    expect(container.querySelector("textarea")!.value).toContain("10. Please clarify warning 10.");
    expect(container.querySelector("textarea")!.value).not.toContain("warning 11.");
    await act(async () => checkboxes[9].click());
    expect(container.querySelector("textarea")!.value).not.toContain("warning 10.");
    expect(container.querySelector("textarea")!.value).toContain("These are the first 9 items that I would like to be addressed.");
    expect(client.draft).toHaveBeenCalledTimes(1);
  });

  it("copies without Graph and audits the included broker issues, never the body", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const client = await mount();
    expect(container.textContent).toContain("No delegated Outlook token");
    expect(container.textContent).not.toContain("Create Outlook draft");
    expect(container.querySelectorAll('input[type="checkbox"]:checked')).toHaveLength(3);
    expect(container.textContent).toContain("2 source warnings");
    expect(container.textContent).toContain("Original warning a");
    expect(button("Copy to clipboard").textContent).toBe("");
    await act(async () => button("Copy to clipboard").click());
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("1. Please provide loss history."));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Subject: Treaty information requests"));
    expect(writeText.mock.calls[0][0]).not.toContain("Pricing threshold");
    expect(client.recordCopy).toHaveBeenCalledWith("SUB-test", expect.objectContaining({ issueIds: ["loss", "location"] }));
    expect(container.textContent).toContain("Copied to clipboard.");
    expect(client.createOutlookDraft).not.toHaveBeenCalled();
  });

  it("regenerates and renumbers locally when an issue is unchecked", async () => {
    const client = await mount();
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => checkbox.click());
    const body = container.querySelector("textarea")!.value;
    expect(body).toContain("1. Please provide location coordinates.");
    expect(body).not.toContain("loss history");
    expect(body).not.toContain("2.");
    expect(body).not.toContain("Pricing");
    expect(client.draft).toHaveBeenCalledTimes(1);
  });

  it("warns before replacing a manually edited body, and leaves recipient edits alone", async () => {
    await mount();
    const textarea = container.querySelector("textarea")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(textarea, "My carefully edited body");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(container.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(textarea.value).toBe("My carefully edited body");
    await act(async () => button("Keep editing").click());
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true);
    expect(textarea.value).toBe("My carefully edited body");
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await act(async () => button("Regenerate body").click());
    expect(textarea.value).toContain("1. Please provide location coordinates.");
    expect(container.querySelector<HTMLInputElement>(".broker-query-fields input")!.value).toBe("alex@example.test");
  });

  it("shows a saved draft link and prevents creating another draft", async () => {
    const client = await mount({ ...draft, graph: { available: true, reason: "" } });
    await act(async () => button("Create Outlook draft").click());
    expect(client.createOutlookDraft).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Draft saved in your Outlook");
    const link = container.querySelector("a")!;
    expect(link.href).toBe("https://outlook.office.com/mail/drafts/id/message");
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
    expect(link.classList.contains("primary")).toBe(true);
    expect(container.textContent).not.toContain("Create Outlook draft");
    expect(button("Create another draft").disabled).toBe(false);
  });

  it("keeps a previously created draft across reopening and requires confirmation for another", async () => {
    const client = await mount({
      ...draft, graph: { available: true, reason: "" },
      outlookDraft: { id: "saved-before", webLink: "https://outlook.office.com/mail/drafts/id/saved-before" },
    });
    expect(container.querySelector("a")?.textContent).toBe("Open in Outlook");
    expect(container.textContent).not.toContain("Create Outlook draft");
    await act(async () => button("Create another draft").click());
    expect(container.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(client.createOutlookDraft).not.toHaveBeenCalled();
    await act(async () => button("Keep existing draft").click());
    expect(client.createOutlookDraft).not.toHaveBeenCalled();
    await act(async () => button("Create another draft").click());
    const confirm = button("Confirm create another draft");
    await act(async () => { confirm.click(); confirm.click(); });
    expect(client.createOutlookDraft).toHaveBeenCalledTimes(1);
    expect(client.createOutlookDraft).toHaveBeenCalledWith("SUB-test", expect.objectContaining({ previousDraftId: "saved-before" }));
    expect(container.querySelector("a")?.href).toContain("/message");
  });

  it("disables creation in flight and latches immediately against double clicks", async () => {
    let finish!: (value: BrokerQueryOutlookDraft) => void;
    const createOutlookDraft = vi.fn(() => new Promise<BrokerQueryOutlookDraft>(resolve => { finish = resolve; }));
    await mount({ ...draft, graph: { available: true, reason: "" } }, { createOutlookDraft });
    const create = button("Create Outlook draft");
    await act(async () => { create.click(); create.click(); });
    expect(create.disabled).toBe(true);
    expect(createOutlookDraft).toHaveBeenCalledTimes(1);
    await act(async () => finish({ id: "saved", webLink: "https://outlook.office.com/mail/drafts/id/saved" }));
    expect(container.querySelector("a")?.textContent).toBe("Open in Outlook");
    expect(container.textContent).not.toContain("Create Outlook draft");
  });

  it("hides Outlook creation after access denial but keeps copying available", async () => {
    await mount({ ...draft, graph: { available: true, reason: "" } }, {
      createOutlookDraft: async () => { throw new BrokerQueryClientError("Mail.ReadWrite consent is required.", 403, "GRAPH_UNAVAILABLE"); },
    });
    await act(async () => button("Create Outlook draft").click());
    expect(container.textContent).not.toContain("Create Outlook draft");
    expect(container.textContent).toContain("Mail.ReadWrite consent is required.");
    expect(button("Copy to clipboard").disabled).toBe(false);
  });

  it("does not claim an audit was recorded when clipboard copy succeeds but audit persistence fails", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } });
    await mount(draft, { recordCopy: async () => { throw new Error("Storage unavailable"); } });
    await act(async () => button("Copy to clipboard").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Copied to clipboard, but the audit event could not be recorded");
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
});
