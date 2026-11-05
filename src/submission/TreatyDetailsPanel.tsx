import { Sparkles } from "lucide-react";
import { useState } from "react";
import type { TreatyDetails, TreatyField } from "./types";

interface TreatyDetailsPanelProps {
  details: TreatyDetails;
  autoFilledFields: Set<TreatyField>;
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
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <input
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

export function TreatyDetailsPanel({
  details,
  autoFilledFields,
  saving,
  onChange,
}: TreatyDetailsPanelProps) {
  return (
    <aside className="panel treaty-details-panel">
      <header>
        <div>
          <h2>Treaty details</h2>
          <p>Review extracted details before routing the submission.</p>
        </div>
        <span>{saving ? "Saving..." : "Draft saved"}</span>
      </header>
      <div className="treaty-form">
        {fields.slice(0, 3).map(({ field, label, type }) => (
          <label key={field}>
            <span>{label}{autoFilledFields.has(field) && <em><Sparkles /> From slip</em>}</span>
            <input
              type={type ?? "text"}
              value={details[field]}
              onChange={(event) => onChange(field, event.target.value)}
            />
          </label>
        ))}
        <label>
          <span>Line of business{autoFilledFields.has("lineOfBusiness") && <em><Sparkles /> From slip</em>}</span>
          <select
            value={details.lineOfBusiness}
            onChange={(event) => onChange("lineOfBusiness", event.target.value)}
          >
            <option value="">Select line of business</option>
            <option>Property Cat</option>
            <option>Specialty</option>
            <option>Casualty</option>
          </select>
        </label>
        {fields.slice(3).map(({ field, label, type }) => (
          <label key={field}>
            <span>{label}{autoFilledFields.has(field) && <em><Sparkles /> From slip</em>}</span>
            {type === "date" ? (
              <LocalizedDateInput
                value={details[field]}
                onChange={(value) => onChange(field, value)}
              />
            ) : (
              <input
                type={type ?? "text"}
                value={details[field]}
                onChange={(event) => onChange(field, event.target.value)}
              />
            )}
          </label>
        ))}
      </div>
    </aside>
  );
}
