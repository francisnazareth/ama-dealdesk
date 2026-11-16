export interface BrokerQueryWarning {
  id: string;
  fileName: string;
  severity: string;
  text: string;
}
export interface BrokerQueryIssue {
  id: string;
  title: string;
  category: "ask_broker" | "underwriter_judgement" | "internal_note";
  question?: string;
  sourceWarningIds: string[];
}
export interface BrokerQueryTemplate {
  to: string;
  cc: string;
  subject: string;
  opening: string;
  closing: string;
  partialList?: boolean;
  responseBy: string;
  dateNotice: string;
}
export interface BrokerQueryDraft {
  warningsHash: string;
  warnings: BrokerQueryWarning[];
  issues: BrokerQueryIssue[];
  template: BrokerQueryTemplate;
  body: string;
  graph: { available: boolean; reason: string };
  notice: string;
  outlookDraft?: BrokerQueryOutlookDraft;
  outlookPending?: boolean;
}
export interface BrokerQueryEditedMessage {
  to: string;
  cc: string;
  subject: string;
  body: string;
  warningsHash: string;
  issueIds: string[];
  previousDraftId?: string;
}
export interface BrokerQueryOutlookDraft { id: string; webLink: string }
export function responseByDate(quoteDeadline: string | null | undefined, now?: Date, timeZone?: string): string;
export function renderBrokerQueryBody(
  template: Pick<BrokerQueryTemplate, "opening" | "closing" | "partialList">,
  issues: BrokerQueryIssue[],
  selectedIds?: string[],
): string;
export function brokerQueryTemplate(
  metadata: {
    quoteDeadline?: string | null;
    brokerName?: string;
    brokerEmail?: string;
    treatyName: string;
    umr?: string;
  },
  options: { displayName: string; companyName: string; now?: Date; timeZone?: string; partialList?: boolean },
): BrokerQueryTemplate;
