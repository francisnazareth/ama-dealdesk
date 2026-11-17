import { createHash } from "node:crypto";

const digest = value => createHash("sha256").update(value).digest("hex");
const instructionPattern = /ignore\b.{0,60}\b(?:instructions?|prompts?|rules)|(?:system|developer|assistant)\s*(?:prompt|message)|reveal\b.{0,60}\b(?:secrets?|tokens?|passwords?)|<\|(?:im_start|system)|(?:send|post|upload|execute)\b.{0,60}\b(?:secrets?|tokens?|passwords?|commands?)|\bhttps?:\/\//i;
const judgementPattern = /\b(?:pricing|vulnerability|tail risk|threshold|risk appetite|price adequacy|technical price)\b/i;
const missingDataPattern = /\b(?:missing|unclear|incomplete|unavailable|absent|unknown|without|no\b|not (?:provided|supplied|included)|data to follow|reconcil|mismatch|discrepanc)/i;
const brokerDataPattern = /\b(?:loss history|loss records?|geocod|coordinates?|locations?|hail[- ]resistance|construction|classifications?|classes|exposure values?|business interruption|survey records?|submission records?|premium|GNPI)\b/i;

export function collectBrokerWarnings(files, intake, reconstruction, termsDraft) {
  const warnings = files.flatMap(file => (file.issues ?? []).map((issue, index) => ({
    id: `warning-${digest(`${file.fileId}|${index}|${issue.message}`).slice(0, 20)}`,
    fileName: file.fileName, severity: issue.severity, text: issue.message,
  })));
  for (const [index, reason] of (intake?.statusReasons ?? []).entries()) {
    warnings.push({
      id: `intake-${digest(`${index}|${reason.code}|${reason.message}`).slice(0, 20)}`,
      fileName: "Intake results", severity: "info", text: reason.message,
    });
  }
  for (const finding of reconstruction?.findings ?? []) {
    if (!["ASK_BROKER", "QUERY_BROKER"].includes(finding.status)) continue;
    const decision = [...(reconstruction.auditEvents ?? [])].reverse()
      .find(event => event.findingId === finding.findingId &&
        ["FindingStatusChanged", "escalation_resolved"].includes(event.eventType));
    warnings.push({
      id: `finding-${finding.findingId}`, fileName: "Exposure Reconstruction",
      severity: finding.severity, category: "ask_broker",
      text: [finding.title, finding.dimension, finding.detail, decision?.details?.reason ?? decision?.details?.comment]
        .filter(Boolean).join(" · "),
    });
  }
  for (const resolution of termsDraft?.referralResolutions ?? []) {
    if (resolution.status !== "RESOLVED_BY_STANDARD_CLAUSE") continue;
    warnings.push({
      id: `finding-wording-${digest(`${resolution.key}|${resolution.toClauseId}|${resolution.toVersion}`).slice(0, 20)}`,
      fileName: "Contract wording", severity: "warning", category: "ask_broker",
      text: `Wording deviation from the slip: ${resolution.fromClauseId} was replaced with house standard ${resolution.toClauseId} v${resolution.toVersion}. Please confirm acceptance of the replacement wording.`,
    });
  }
  return warnings.filter(warning => typeof warning.text === "string" && warning.text.trim())
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function brokerWarningsHash(warnings) {
  return digest(`broker-query-v3-first-10-source-warnings|${JSON.stringify(warnings)}`);
}

function safeText(text) {
  return text.split(instructionPattern)[0].replace(/[\u0000-\u001f]/g, " ").trim();
}

function sourceCategory(warning) {
  const text = safeText(warning.text);
  if (!text) return "internal_note";
  if (judgementPattern.test(text) &&
    !(missingDataPattern.test(text) && brokerDataPattern.test(text))) return "underwriter_judgement";
  if (warning.severity === "info" &&
    !/\b(?:missing|unclear|incomplete|unavailable|not provided|not supplied|reconcil|mismatch)\b/i.test(text)) return "internal_note";
  return "ask_broker";
}

function order(issue) {
  const text = `${issue.title} ${issue.question ?? ""}`;
  if (/loss history|triangles?|claims?|loss runs?|paid|incurred|accident year/i.test(text)) return 0;
  if (/location|geocod|latitude|longitude|coordinates/i.test(text)) return 1;
  if (/exposure|values?|\bTIV\b|sum insured/i.test(text)) return 2;
  if (/model|reconcil|AAL|EP curve/i.test(text)) return 3;
  if (/records?|documents?|slip|schedule|wording/i.test(text)) return 4;
  return 5;
}

export function prepareBrokerIssues(warnings) {
  const issues = warnings.map(warning => {
    const category = warning.category === "ask_broker" ? "ask_broker" : sourceCategory(warning);
    const text = safeText(warning.text);
    const title = text.length <= 180 ? text : text.slice(0, 180).replace(/\s+\S*$/, "");
    return {
      id: `issue-${digest(warning.id).slice(0, 20)}`,
      title: title || "Document text requires internal review",
      category,
      ...(category === "ask_broker" ? { question: `Please clarify: ${text}` } : {}),
      sourceWarningIds: [warning.id],
    };
  }).sort((a, b) => Number(b.sourceWarningIds[0].startsWith("finding-")) - Number(a.sourceWarningIds[0].startsWith("finding-")) ||
    order(a) - order(b) || a.title.localeCompare(b.title));
  return { issues: issues.slice(0, 10) };
}
