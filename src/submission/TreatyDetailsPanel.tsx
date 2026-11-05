import { Sparkles } from "lucide-react";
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
            <input
              type={type ?? "text"}
              value={details[field]}
              onChange={(event) => onChange(field, event.target.value)}
            />
          </label>
        ))}
      </div>
    </aside>
  );
}
