import { useState, type ReactNode } from "react";
import type { ContractPreviewData, ContractSection, TermsClause } from "./types";
import { ProvenanceScope, ValueSource } from "../review/Provenance";

function Gap({ children }: { children: string }) {
  return <span className="contract-gap">{`[TBC \u2013 ${children}]`}</span>;
}

function percent(value: number | null, digits = 2) {
  return value == null ? <Gap>percentage</Gap> : `${(value * 100).toFixed(digits)}%`;
}

function money(value: number | null, currency: string | null) {
  if (value == null) return <Gap>amount</Gap>;
  const formatted = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 }).format(value);
  return currency ? `${currency} ${formatted}` : <><Gap>currency</Gap> {formatted}</>;
}

function date(value: string | null) {
  return value ? new Date(value).toLocaleDateString("en-GB", {
    day: "2-digit", month: "long", year: "numeric", timeZone: "UTC",
  }) : null;
}

export function ContractDocument({
  data,
  referenceId,
  editable = false,
  onEditClause,
  onEditSubjectivity,
  onEditSection,
}: {
  data: ContractPreviewData;
  referenceId?: string;
  editable?: boolean;
  onEditClause?: (id: string) => void;
  onEditSubjectivity?: (index: number) => void;
  onEditSection?: (section: ContractSection) => void;
}) {
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const { draft, schedule, letterhead, premium } = data;
  const details = draft.contractFields ?? {};
  const editSection = (section: ContractSection, label: string) => editable &&
    <button className="button secondary contract-edit-control" onClick={() => onEditSection?.(section)}>{label}</button>;
  const currency = schedule.currency;
  const generated = date(data.generatedAt);
  const footer = `UMR ${draft.umr} | Treaty ${draft.treatyId} | Draft v${draft.draftVersion} | Generated ${generated ?? "TBC"}`;
  const fields: Array<[string, ReactNode]> = [
    ["Type", schedule.contractType ?? <Gap>contract type</Gap>],
    ["Reinsured", schedule.reinsured ?? <Gap>reinsured</Gap>],
    ["Reinsurers", "As per signing schedule, each for its own proportion."],
    ["Period and basis", <>{date(schedule.inception) ?? <Gap>inception</Gap>} to {date(schedule.expiry) ?? <Gap>expiry</Gap>}; {schedule.basis ?? <Gap>period basis</Gap>}</>],
    ["Territory", schedule.territory ?? <Gap>territory</Gap>],
    ["Perils", schedule.perils ?? <Gap>perils</Gap>],
    ["Currency", currency ?? <Gap>currency</Gap>],
    ...(schedule.interest ? [["Interest", schedule.interest] as [string, ReactNode]] : []),
  ];
  const markers = (layer?: string, clauseId?: string, section = "schedule") => data.reviews
    .filter(item => item.open && (layer ? item.layer === layer : clauseId ? item.clauseId === clauseId :
      !item.layer && !item.clauseId && (item.parameter ? item.parameter === section : section === "schedule")))
    .map(item => (
      <aside className="contract-review-marker" key={item.key} role="note">
        {item.layer && `${item.layer}: `}{item.parameter && `${item.parameter}: `}{item.status}
      </aside>
    ));
  const renderClause = (clause: TermsClause, number: string) => {
    const sourceIndex = draft.clauses.findIndex(item => item.clauseId === clause.clauseId);
    return (
    <div className="contract-wording" key={clause.clauseId}>
      <div className="contract-section-heading">
        <h4>{number} {clause.title} <small>[{clause.source === "manual_edit" ? "manually edited from " : ""}{clause.clauseId} v{clause.version}]</small></h4>
        {editable && <button className="button secondary contract-edit-control" onClick={() => onEditClause?.(clause.clauseId)}>Edit section</button>}
      </div>
      {markers(undefined, clause.clauseId)}
      <p>{sourceIndex >= 0
        ? <ValueSource path={`/clauses/${sourceIndex}`} label={clause.title}>{clause.text}</ValueSource>
        : <>{clause.text} <small>Source not captured</small></>}</p>
    </div>
    );
  };
  const group = (name: ContractPreviewData["clauses"][number]["group"]) => data.clauses.filter(clause => clause.group === name);
  const lossClauses = group("loss");
  const conditionClauses = group("conditions");
  const securityClauses = group("security");
  const lawClauses = group("law");
  const unknownClauses = [...new Set(data.reviews.filter(item =>
    item.clauseId && !data.clauses.some(clause => clause.clauseId === item.clauseId)).map(item => item.clauseId!))];
  const approvedBy = (role: RegExp, kind: "ESCALATION" | "RELEASE", keys?: string[]) => draft.approvals
    .filter(item => item.action === "APPROVE" && item.kind === kind && role.test(item.actorRole) &&
      (!keys || keys.includes(item.escalationKey ?? "")))
    .map(item => `${item.decidedBy} (${date(item.decidedAt)})`).join("; ");
  const seniorKeys = draft.escalations.filter(item => item.rule === "rate_below_technical_authority")
    .map(item => [item.rule, item.layer ?? "", item.clauseId ?? "", item.parameter ?? ""].join(":"));
  const releaseApproval = draft.approvals.find(item => item.kind === "RELEASE" && item.action === "APPROVE");
  const lifecycle = data.binding;
  const quoted = ["QUOTE_RELEASED", "FIRM_ORDER_RECEIVED"].includes(lifecycle?.status ?? "");

  return (
    <ProvenanceScope referenceId={referenceId ?? draft.treatyId} artifactId={draft.id}>
      <style media="print">{`@page {
        size: A4; margin: 18mm 15mm 25mm;
        @bottom-center {
          content: ${JSON.stringify(footer)} "\\A Page " counter(page) " of " counter(pages);
          white-space: pre-wrap; font: 12px Georgia, serif; color: #334155;
        }
      }`}</style>
      <article className="contract-preview" aria-label={lifecycle?.status === "BOUND" ? "Bound reinsurance contract" : quoted ? "Quoted reinsurance contract" : "Draft reinsurance contract"}>
        <div className="contract-watermark" aria-hidden="true">
          {lifecycle?.status === "BOUND" ? "BOUND" : quoted ? "QUOTED" : "DRAFT \u2013 NOT BINDING UNTIL SIGNED"}</div>
        <header className="contract-letterhead">
          <div className="contract-letterhead-brand">
            {letterhead.logoPath && failedLogo !== letterhead.logoPath
              ? <img src={letterhead.logoPath} alt={letterhead.name ?? "Reinsurer"} onError={() => setFailedLogo(letterhead.logoPath)} />
              : <strong>{letterhead.name ?? <Gap>reinsurer name</Gap>}</strong>}
          </div>
          <address>
            <strong>{letterhead.legalName ?? <Gap>reinsurer legal name</Gap>}</strong>
            {letterhead.addressLines.length
              ? letterhead.addressLines.map((line, index) => <span key={index}>{line}</span>)
              : <Gap>reinsurer address</Gap>}
          </address>
        </header>
        {editSection("letterhead", "Edit letterhead")}
        <div className="contract-title">
          <h2>{schedule.contractType ?? <Gap>type</Gap>} Reinsurance Contract {schedule.underwritingYear ?? <Gap>year</Gap>}</h2>
          {schedule.programmeName && <p>{schedule.programmeName}</p>}
          <p>UMR {draft.umr} · Treaty {draft.treatyId} · Draft v{draft.draftVersion}</p>
          <p>Generated {generated ?? <Gap>generated date</Gap>}</p>
        </div>

        <section className="contract-article contract-schedule">
          <div className="contract-section-heading"><h3>Article 1 — Schedule</h3>{editSection("schedule", "Edit schedule")}</div>
          <dl className="contract-schedule-fields">{fields.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}</dl>
          {markers()}
        </section>

        <section className="contract-article">
          <h3>Article 2 — Limits, retentions and rates</h3>
          {editable && <p className="contract-edit-control">Confirmed rates, limits and calculated premiums are read-only.</p>}
          <table className="contract-layers-table">
            <caption className="sr-only">Quoted layer terms for 100% of the programme</caption>
            <thead><tr>
              <th scope="col">Layer</th><th scope="col">Limit</th><th scope="col">Excess of</th>
              <th scope="col">Reinstatements</th><th scope="col">Rate on line (quoted)</th>
              <th scope="col">Deposit premium</th><th scope="col">Adjustment rate (% GNPI)</th>
            </tr></thead>
            <tbody>{data.layers.map(layer => (
              <tr key={layer.layer} className={data.reviews.some(item => item.open && item.layer === layer.layer) ? "contract-layer-under-review" : undefined}>
                <th scope="row">{layer.layer}</th>
                <td>{money(layer.limit, currency)}</td><td>{money(layer.attachment, currency)}</td>
                <td>{layer.reinstatements || <Gap>reinstatements</Gap>}</td>
                <td>{percent(layer.quotedRol)}</td><td>{money(layer.depositPremium, currency)}</td>
                <td>{percent(layer.adjustmentRateOfGnpi, 3)}</td>
              </tr>
            ))}</tbody>
          </table>
          {data.layers.flatMap(layer => markers(layer.layer))}
        </section>

        <section className="contract-article">
          <div className="contract-section-heading"><h3>Article 3 — Premium</h3>{editSection("premium", "Edit premium wording")}</div>
          {markers(undefined, undefined, "premium")}
          <dl className="contract-schedule-fields">
            <div><dt>Deposit premium total (100%)</dt><dd>{money(premium.depositPremiumTotal, currency)}</dd></div>
            <div><dt>Minimum and deposit premium</dt><dd>{premium.minimumAndDepositPct == null
              ? <Gap>minimum and deposit percentage</Gap>
              : <>{percent(premium.minimumAndDepositPct)} of the deposit premium total: {money(premium.minimumAndDeposit, currency)}</>}</dd></div>
            <div><dt>Estimated GNPI</dt><dd>{money(premium.gnpiEstimate, currency)}</dd></div>
            <div><dt>Instalments</dt><dd>{premium.instalments ?? <Gap>instalment schedule</Gap>}</dd></div>
            <div><dt>Payment terms</dt><dd>{premium.paymentTerms ?? <Gap>premium payment terms</Gap>}</dd></div>
            <div><dt>Adjustment</dt><dd>{premium.adjustment ?? <Gap>premium adjustment terms and deadline</Gap>}</dd></div>
            <div><dt>Brokerage</dt><dd>{premium.brokeragePct == null ? <Gap>brokerage percentage</Gap> : percent(premium.brokeragePct)}</dd></div>
          </dl>
        </section>

        <section className="contract-article">
          <div className="contract-section-heading"><h3>Article 4 — Ultimate net loss and loss occurrence</h3>{editSection("loss", "Edit loss definitions")}</div>
          {markers(undefined, undefined, "loss")}
          {details.ultimateNetLoss ? <><h4>Ultimate net loss — manually entered wording</h4><p>{details.ultimateNetLoss}</p></>
            : !lossClauses.some(clause => /ultimate net loss/i.test(clause.title)) && <p><Gap>approved ultimate net loss definition</Gap></p>}
          {details.lossOccurrence ? <><h4>Loss occurrence — manually entered wording</h4><p>{details.lossOccurrence}</p></>
            : !lossClauses.some(clause => /loss occurrence|hours clause/i.test(clause.title)) && <p><Gap>approved loss occurrence definition</Gap></p>}
          {lossClauses.map((clause, index) => renderClause(clause, `4.${index + 1}`))}
        </section>

        <section className="contract-article">
          <div className="contract-section-heading"><h3>Article 5 — Conditions and exclusions</h3>{editSection("conditions", "Edit additional conditions")}</div>
          {markers(undefined, undefined, "conditions")}
          {conditionClauses.map((clause, index) => renderClause(clause, `5.${index + 1}`))}
          {unknownClauses.map((id, index) => (
            <div className="contract-wording" key={id}>
              <h4>5.{conditionClauses.length + index + 1} {id}</h4>
              {markers(undefined, id)}<p><Gap>{`approved wording for ${id}`}</Gap></p>
            </div>
          ))}
          {details.conditions && <><h4>Additional manually entered conditions</h4><p>{details.conditions}</p></>}
          {!conditionClauses.length && !unknownClauses.length && !details.conditions && <p><Gap>conditions and exclusions</Gap></p>}
        </section>

        <section className="contract-article">
          <h3>Article 6 — Subjectivities</h3>
          {draft.subjectivities.length ? <ol className="contract-subjectivities">
            {draft.subjectivities.map((subjectivity, index) => (
              <li key={`${subjectivity.source}:${index}`}>
                <div className="contract-subjectivity">
                  <p>{subjectivity.text}</p>
                  {editable && <button className="button secondary contract-edit-control" onClick={() => onEditSubjectivity?.(index)}>Edit</button>}
                </div>
              </li>
            ))}
          </ol> : <p>No subjectivities recorded in this draft.</p>}
        </section>

        <section className="contract-article">
          <div className="contract-section-heading"><h3>Article 7 — Security, regulatory and subscription</h3>{editSection("security", "Edit security and subscription")}</div>
          {markers(undefined, undefined, "security")}
          {securityClauses.map((clause, index) => renderClause(clause, `7.${index + 1}`))}
          {details.security && <><h4>Additional manually entered security wording</h4><p>{details.security}</p></>}
          {!securityClauses.length && !details.security && <p><Gap>approved security and regulatory wording</Gap></p>}
          <p>Proposed written line: {percent(draft.ourProposedWrittenLinePct)}. See the signing schedule below.</p>
          <p>{details.subscription ?? <Gap>subscription and claims agreement arrangements</Gap>}</p>
        </section>

        <section className="contract-article">
          <div className="contract-section-heading"><h3>Article 8 — Law and jurisdiction</h3>{editSection("law", "Edit law and jurisdiction")}</div>
          {markers(undefined, undefined, "law")}
          {details.law && <><h4>Manually entered governing law and arbitration wording</h4><p>{details.law}</p></>}
          {lawClauses.length ? lawClauses.map((clause, index) => renderClause(clause, `8.${index + 1}`))
            : !details.law && <p><Gap>governing law and arbitration clause</Gap></p>}
        </section>

        <section className="contract-signing">
          <div className="contract-section-heading"><h3>Signing schedule</h3>{editSection("signing", "Edit signing details")}</div>
          {markers(undefined, undefined, "signing")}
          <table>
            <thead><tr><th>Reinsurer</th><th>Line % (proposed)</th><th>Lead / follow</th><th>Signature</th><th>Date</th></tr></thead>
            <tbody><tr>
              <td>{letterhead.legalName ?? letterhead.name ?? <Gap>reinsurer name</Gap>}</td>
              <td>{percent(draft.ourProposedWrittenLinePct)}</td><td>{data.participation?.placementRole ?? details.leadFollow ?? <Gap>lead / follow</Gap>}</td>
              <td><span className="contract-signature-line" aria-label="Reinsurer signature" /></td>
              <td><span className="contract-signature-line" aria-label="Signature date" /></td>
            </tr></tbody>
          </table>
          <p>{details.subscribers ?? <Gap>remaining subscribing reinsurers and lines</Gap>}</p>
        </section>

        <section className="contract-appendix">
          <h3>Appendix A — Deviation summary</h3>
          {data.deviations.length ? <table>
            <thead><tr><th>Item</th><th>Type</th><th>Detail</th><th>Status</th></tr></thead>
            <tbody>{data.deviations.map((item, index) => (
              <tr key={index}><th scope="row">{item.item}</th><td>{item.type}</td><td>{item.detail}</td><td>{item.status}</td></tr>
            ))}</tbody>
          </table> : <p>No deviations recorded.</p>}
        </section>

        <section className="contract-approval">
          <h3>Approval</h3>
          <dl className="contract-schedule-fields">
            <div><dt>Prepared by (agent)</dt><dd>{data.preparedBy}</dd></div>
            <div><dt>Quote sent for approval</dt><dd>{data.binding?.currentApprovalId && data.binding.requestedBy
              ? `${data.binding.requestedBy.displayName} · ${data.binding.requestedBy.upn} · ${new Date(data.binding.requestedAt!).toLocaleString()}`
              : lifecycle?.approvedTermsHash ? "Not required: quote within delegated authority."
                : approvedBy(/underwriter/i, "RELEASE") || "Not requested."}
              {data.underwriters.length > 0 && <p>Pricing decisions recorded by {data.underwriters.join(", ")}.</p>}</dd></div>
            <div><dt>Four-eyes approval</dt><dd>{data.fourEyesApproved && data.binding?.decision
              ? `${data.binding.decision.decidedBy.displayName} (Senior Underwriter) · ${data.binding.decision.decidedBy.upn} · ${new Date(data.binding.decision.decidedAt).toLocaleString()} · ${data.binding.decision.comment}`
              : data.binding?.status === "PENDING_FOUR_EYES" ? "Pending four-eyes approval."
                : lifecycle?.approvedTermsHash ? "Not required: quote within delegated authority."
                  : seniorKeys.length ? approvedBy(/^SeniorUnderwriter$/, "ESCALATION", seniorKeys) || <Gap>senior underwriter approval</Gap>
                    : "No senior referral recorded."}</dd></div>
            <div><dt>Quote released</dt><dd>{lifecycle?.quoteRelease
              ? `${lifecycle.quoteRelease.releasedBy.displayName} · ${new Date(lifecycle.quoteRelease.releasedAt).toLocaleString()}`
              : "Not released."}</dd></div>
            <div><dt>Firm order</dt><dd>{lifecycle?.firmOrder
              ? `${lifecycle.firmOrder.date} · ${lifecycle.firmOrder.brokerReference}` : "Not recorded."}</dd></div>
            <div><dt>Bound by</dt><dd>{lifecycle?.boundBy
              ? `${lifecycle.boundBy.displayName} · ${lifecycle.boundBy.upn} · ${new Date(lifecycle.boundAt!).toLocaleString()}` : "Not bound."}</dd></div>
            <div><dt>Legal sign-off</dt><dd>{approvedBy(/legal/i, "ESCALATION") ||
              (data.reviews.some(item => item.needsLegal) ? <Gap>Legal sign-off not recorded</Gap> : "No open Legal referral.")}</dd></div>
            <div><dt>Date</dt><dd>{date(data.binding?.decision?.decidedAt ?? releaseApproval?.decidedAt ?? null) ?? <Gap>approval date</Gap>}</dd></div>
          </dl>
        </section>
        <footer className="contract-screen-footer">{footer}</footer>
      </article>
    </ProvenanceScope>
  );
}
