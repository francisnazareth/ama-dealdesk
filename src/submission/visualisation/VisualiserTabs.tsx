import type { ReactNode } from "react";

export function VisualiserTabs<T extends string>({ label, options, value, onChange, panelId, id }: {
  label: string; options: { value: T; label: string; icon?: ReactNode }[]; value: T; onChange: (value: T) => void; panelId: string; id: string;
}) {
  return <div role="tablist" aria-label={label} className="triangle-tabs">
    {options.map((option, i) => <button type="button" role="tab" id={`${id}-${option.value}`}
      key={option.value} aria-selected={value === option.value} aria-controls={panelId}
      tabIndex={value === option.value ? 0 : -1}
      onClick={() => onChange(option.value)}
      onKeyDown={event => {
        const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (!direction && event.key !== "Home" && event.key !== "End") return;
        event.preventDefault();
        const index = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : (i + direction + options.length) % options.length;
        onChange(options[index].value);
        document.getElementById(`${id}-${options[index].value}`)?.focus();
      }}>{option.icon}{option.label}</button>)}
  </div>;
}
