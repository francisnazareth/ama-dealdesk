import { Check, CheckCircle2, Pencil, Sparkles } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ProvenanceScope, ValueSource } from "../review/Provenance";
import type {
  TreatyDetails,
  TreatyField,
  TreatyFieldExtraction,
  TreatyFieldExtractions,
  TreatyDetailsConfirmation,
} from "./types";

interface TreatyDetailsPanelProps {
  referenceId?: string;
  artifactId?: string;
  details: TreatyDetails;
  fieldExtractions: TreatyFieldExtractions;
  saving: boolean;
  confirming: boolean;
  extractionRunning: boolean;
  confirmation?: TreatyDetailsConfirmation;
  onChange: (field: TreatyField, value: string) => void;
  onConfirm: () => void;
}

const fields: Array<{
  field: TreatyField;
  label: string;
  type?: string;
}> = [
  { field: "cedent", label: "Cedent" },
  { field: "broker", label: "Broker" },
  { field: "umr", label: "Unique Market Reference (UMR)" },
  { field: "inceptionDate", label: "Inception date", type: "date" },
  { field: "quoteDeadline", label: "Quote deadline", type: "date" },
  { field: "assignedUnderwriter", label: "Assigned underwriter" },
];

function formatDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function LocalizedDateInput({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      placeholder="YYYY-MM-DD"
      value={editing ? value : formatDate(value)}
      onFocus={() => setEditing(true)}
      onBlur={() => setEditing(false)}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function ProvenanceMarker({
  field,
  label,
  extraction,
  confirmed,
}: {
  field: TreatyField;
  label: string;
  extraction: TreatyFieldExtraction;
  confirmed?: boolean;
}) {
  const edited = extraction.state === "edited";
  const needsCheck =
    !edited && (extraction.conflict || extraction.confidence < 0.85);
  const tooltipId = `${field}-provenance`;
  return (
    <>
      <button
        type="button"
        className={`field-provenance-marker${edited ? " is-edited" : ""}${needsCheck ? " needs-check" : ""}${confirmed ? " is-confirmed" : ""}`}
        aria-label={`${label} ${edited ? "was edited after AI extraction" : "AI extraction details"}`}
        aria-describedby={tooltipId}
      >
        {confirmed ? <CheckCircle2 /> : edited ? <Pencil /> : <Sparkles />}
        {(edited || needsCheck) && <span>{edited ? "Edited" : "Check"}</span>}
      </button>
      <span className="field-provenance-tooltip" id={tooltipId} role="tooltip">
        <span><strong>Source:</strong> {extraction.sourceFile}, {extraction.sourceLocator}</span>
        <span><strong>Extracted text:</strong> “{extraction.extractedText}”</span>
        <span><strong>Confidence:</strong> {Math.round(extraction.confidence * 100)}%</span>
        {extraction.conflict && <span><strong>Check:</strong> This value conflicts with another document.</span>}
        {edited && <span><strong>Original AI value:</strong> {extraction.originalValue}</span>}
      </span>
    </>
  );
}

function TreatyFieldControl({
  field,
  label,
  extraction,
  children,
  confirmed,
}: {
  field: TreatyField;
  label: string;
  extraction?: TreatyFieldExtraction;
  children: ReactNode;
  confirmed?: boolean;
}) {
  const edited = extraction?.state === "edited";
  const needsCheck =
    extraction &&
    !edited &&
    (extraction.conflict || extraction.confidence < 0.85);
  return (
    <div className="treaty-field">
      <label htmlFor={`treaty-${field}`}>{label}</label>
      <div
        className={`treaty-field-control${extraction ? " has-provenance" : ""}${needsCheck ? " needs-check" : ""}`}
      >
        {children}
        {extraction && (
          <ProvenanceMarker
            field={field}
            label={label}
            extraction={extraction}
            confirmed={confirmed}
          />
        )}
      </div>
    </div>
  );
}

export function TreatyDetailsPanel({
  referenceId,
  artifactId,
  details,
  fieldExtractions,
  saving,
  confirming,
  extractionRunning,
  confirmation,
  onChange,
  onConfirm,
}: TreatyDetailsPanelProps) {
  const [editingConfirmed, setEditingConfirmed] = useState(false);
  const extractedFields = Object.values(fieldExtractions).filter(Boolean);
  const sourceFiles = Array.from(
    new Set(extractedFields.map((extraction) => extraction.sourceFile)),
  );
  const sourceSummary =
    sourceFiles.length === 1
      ? sourceFiles[0]
      : `${sourceFiles.length} source documents`;
  const requiredValues = Object.entries(details)
    .filter(([field]) => field !== "assignedUnderwriter")
    .map(([, value]) => value);
  const detailsValid =
    requiredValues.every((value) => value.trim().length > 0) &&
    [details.inceptionDate, details.quoteDeadline].every(
      (value) =>
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(Date.parse(`${value}T00:00:00Z`)),
    );
  const showConfirmedSummary = Boolean(confirmation) && !editingConfirmed;
  const confirmationTime = confirmation
    ? new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(confirmation.at))
    : "";

  return (
    <ProvenanceScope referenceId={referenceId} artifactId={artifactId}>
    <aside className={`panel treaty-details-panel${confirmation ? " is-confirmed" : ""}`}>
      <header>
        <div>
          <h2>Treaty details</h2>
          <p>
            {showConfirmedSummary
              ? "Confirmed and ready for underwriting."
              : "Review extracted details before routing the submission."}
          </p>
        </div>
      </header>
      {showConfirmedSummary ? (
        <div className="treaty-confirmed-summary">
          <dl>
            {fields.slice(0, 3).map(({ field, label }) => (
              <div key={field}>
                <dt>{label}</dt>
                <dd>{field === "umr" ? <ValueSource path="/treatyDetails/umr" label={label}>{details[field]}</ValueSource> : details[field]}</dd>
              </div>
            ))}
            <div>
              <dt>Line of business</dt>
              <dd>{details.lineOfBusiness}</dd>
            </div>
            {fields.slice(3).map(({ field, label }) => (
              <div key={field}>
                <dt>{label}</dt>
                <dd>
                  {field === "inceptionDate" || field === "quoteDeadline"
                    ? <ValueSource path={`/treatyDetails/${field}`} label={label}>{formatDate(details[field])}</ValueSource>
                    : details[field] || "Unassigned"}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <>
          {extractedFields.length > 0 && (
            <div className="treaty-extraction-summary">
              <Sparkles />
              <span>
                <strong>
                  {extractedFields.length} fields auto-filled from {sourceSummary}
                </strong>
                {" · "}Review before submitting.
              </span>
            </div>
          )}
          <div className="treaty-details-body">
          <div className="treaty-form">
        {fields.slice(0, 3).map(({ field, label, type }) => (
          <TreatyFieldControl
            key={field}
            field={field}
            label={label}
            extraction={fieldExtractions[field]}
            confirmed={Boolean(confirmation)}
          >
            <input
              id={`treaty-${field}`}
              type={type ?? "text"}
              value={details[field]}
              onChange={(event) => onChange(field, event.target.value)}
            />
          </TreatyFieldControl>
        ))}
        <TreatyFieldControl
          field="lineOfBusiness"
          label="Line of business"
          extraction={fieldExtractions.lineOfBusiness}
          confirmed={Boolean(confirmation)}
        >
          <select
            id="treaty-lineOfBusiness"
            value={details.lineOfBusiness}
            onChange={(event) => onChange("lineOfBusiness", event.target.value)}
          >
            <option value="">Select line of business</option>
            <option>Property Cat</option>
            <option>Specialty</option>
            <option>Casualty</option>
          </select>
        </TreatyFieldControl>
        {fields.slice(3).map(({ field, label, type }) => (
          <TreatyFieldControl
            key={field}
            field={field}
            label={label}
            extraction={fieldExtractions[field]}
            confirmed={Boolean(confirmation)}
          >
            {type === "date" ? (
              <LocalizedDateInput
                id={`treaty-${field}`}
                value={details[field]}
                onChange={(value) => onChange(field, value)}
              />
            ) : (
              <input
                id={`treaty-${field}`}
                type={type ?? "text"}
                value={details[field]}
                onChange={(event) => onChange(field, event.target.value)}
              />
            )}
          </TreatyFieldControl>
        ))}
          </div>
          </div>
          {referenceId && artifactId && <div className="intake-snapshot-evidence">
            <p>Captured intake evidence. Current form edits may differ; these links open the last captured values, not unsaved inputs.</p>
            {fields.filter(({ field }) => ["umr", "inceptionDate", "quoteDeadline"].includes(field)).map(({ field, label }) =>
              <p key={field}><ValueSource path={`/treatyDetails/${field}`} label={`captured ${label}`}>View captured {label}</ValueSource></p>)}
          </div>}
        </>
      )}
      <footer className="treaty-details-footer">
        {showConfirmedSummary ? (
          <div className="treaty-confirmed-footer">
        <span>
          <Check aria-hidden="true" />
          Confirmed by {confirmation?.by} · {confirmationTime}
        </span>
        <button
          type="button"
          className="inline-link treaty-edit-link"
          onClick={() => setEditingConfirmed(true)}
        >
          Edit
        </button>
          </div>
        ) : (
          <>
        <span>
          {extractedFields.length} fields auto-filled by AI · check before
          confirming
        </span>
        <button
          type="button"
          className="button primary treaty-confirm-button"
          disabled={
            confirming ||
            saving ||
            extractionRunning ||
            !detailsValid
          }
          onClick={onConfirm}
        >
          <Check aria-hidden="true" />
          {confirming ? "Confirming..." : "Confirm details"}
        </button>
          </>
        )}
      </footer>
    </aside>
    </ProvenanceScope>
  );
}
