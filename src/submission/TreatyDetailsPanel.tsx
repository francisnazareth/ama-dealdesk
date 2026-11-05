import { Pencil, Sparkles } from "lucide-react";
import { useState, type ReactNode } from "react";
import type {
  TreatyDetails,
  TreatyField,
  TreatyFieldExtraction,
  TreatyFieldExtractions,
} from "./types";

interface TreatyDetailsPanelProps {
  details: TreatyDetails;
  fieldExtractions: TreatyFieldExtractions;
  saving: boolean;
  onChange: (field: TreatyField, value: string) => void;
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
}: {
  field: TreatyField;
  label: string;
  extraction: TreatyFieldExtraction;
}) {
  const edited = extraction.state === "edited";
  const needsCheck =
    !edited && (extraction.conflict || extraction.confidence < 0.85);
  const tooltipId = `${field}-provenance`;
  return (
    <>
      <button
        type="button"
        className={`field-provenance-marker${edited ? " is-edited" : ""}${needsCheck ? " needs-check" : ""}`}
        aria-label={`${label} ${edited ? "was edited after AI extraction" : "AI extraction details"}`}
        aria-describedby={tooltipId}
      >
        {edited ? <Pencil /> : <Sparkles />}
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
}: {
  field: TreatyField;
  label: string;
  extraction?: TreatyFieldExtraction;
  children: ReactNode;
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
          />
        )}
      </div>
    </div>
  );
}

export function TreatyDetailsPanel({
  details,
  fieldExtractions,
  saving,
  onChange,
}: TreatyDetailsPanelProps) {
  const extractedFields = Object.values(fieldExtractions).filter(Boolean);
  const sourceFiles = Array.from(
    new Set(extractedFields.map((extraction) => extraction.sourceFile)),
  );
  const sourceSummary =
    sourceFiles.length === 1
      ? sourceFiles[0]
      : `${sourceFiles.length} source documents`;

  return (
    <aside className="panel treaty-details-panel">
      <header>
        <div>
          <h2>Treaty details</h2>
          <p>Review extracted details before routing the submission.</p>
        </div>
        <span>{saving ? "Saving..." : "Draft saved"}</span>
      </header>
      {extractedFields.length > 0 && (
        <div className="treaty-extraction-summary">
          <Sparkles />
          <span>
            <strong>{extractedFields.length} fields auto-filled from {sourceSummary}</strong>
            {" · "}Review before submitting.
          </span>
        </div>
      )}
      <div className="treaty-form">
        {fields.slice(0, 3).map(({ field, label, type }) => (
          <TreatyFieldControl
            key={field}
            field={field}
            label={label}
            extraction={fieldExtractions[field]}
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
    </aside>
  );
}
