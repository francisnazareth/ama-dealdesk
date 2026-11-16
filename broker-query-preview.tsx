import { useState } from "react";
import { createRoot } from "react-dom/client";
import { demoUsers } from "./src/auth";
import { I18nProvider } from "./src/i18n";
import { NewSubmissionPage } from "./src/submission/NewSubmissionPage";
import { BrokerQueryDialog } from "./src/submission/BrokerQueryDialog";
import { createTestSubmissionService } from "./src/submission/submissionService";
import type { BrokerQueryClient } from "./src/submission/brokerQueryService";
import { brokerQueryTemplate, renderBrokerQueryBody, type BrokerQueryDraft } from "./server/broker-query-template.mjs";
import "./src/styles.css";

const service = createTestSubmissionService();
const issues: BrokerQueryDraft["issues"] = Array.from({ length: 60 }, (_, index) => ({
  id: `issue-${index}`,
  title: `Missing loss history or exposure information for source document ${index + 1}; please review the original warning and supporting records.`,
  category: "ask_broker",
  question: `Please provide the missing information for source document ${index + 1}.`,
  sourceWarningIds: [`warning-${index}`],
}));
const template = brokerQueryTemplate({
  treatyName: "Demo treaty", umr: "DEMO", brokerName: "Alex Broker",
  brokerEmail: "alex@example.test", quoteDeadline: "2026-12-11",
}, { displayName: "Atlas reviewer", companyName: "Demo Re", timeZone: "Europe/Zurich" });
const draft: BrokerQueryDraft = {
  warningsHash: "preview",
  issues, template,
  warnings: issues.map((issue, index) => ({
    id: `warning-${index}`, fileName: "loss-history.xlsx", severity: "warning", text: issue.title,
  })),
  body: renderBrokerQueryBody(template, issues),
  graph: { available: true, reason: "" },
  notice: "Model consolidation was unavailable or invalid. Issues were grouped deterministically; review before using the draft.",
};
const client: BrokerQueryClient = {
  draft: async () => draft,
  createOutlookDraft: async () => { throw new Error("Outlook is disabled in this preview."); },
  recordCopy: async () => {},
};

function Preview() {
  const [draftId, setDraftId] = useState<string>();
  const brokerOnly = new URLSearchParams(location.search).has("broker");
  return <I18nProvider>
    <main className="content submission-content">
      <NewSubmissionPage currentUser={demoUsers[0]} service={service}
        onCancel={() => {}} onDirtyChange={() => {}} onSubmitted={() => {}}
        onDraftBrokerQuery={setDraftId} />
    </main>
    {(draftId || brokerOnly) && <BrokerQueryDialog submissionId={draftId ?? "SUB-PREVIEW"}
      onClose={() => setDraftId(undefined)} client={client} />}
  </I18nProvider>;
}

createRoot(document.getElementById("root")!).render(<Preview />);
