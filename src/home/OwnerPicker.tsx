import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Search, UserRound } from "lucide-react";
import type { DemoUser } from "../domain";
import { principalDisplayName } from "../auth";
import underwriters from "../underwriters.json";
import type { DashboardSubmission } from "./dashboard";

export function OwnerPicker({ row, user, onAssign }: {
  row: DashboardSubmission;
  user: DemoUser;
  onAssign: (row: DashboardSubmission, userId: string | null) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [position, setPosition] = useState({ top: 0, left: 0, maxHeight: 380 });
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef(false);
  const listId = useId();
  const ownerName = principalDisplayName(row.ownerName);
  const people = underwriters.filter(person =>
    `${person.name} ${person.email}`.toLowerCase().includes(query.trim().toLowerCase()));
  const options = [
    ...(!query.trim() || "unassigned".includes(query.trim().toLowerCase())
      ? [{ id: null, name: "Unassigned", email: "", initials: "" }] : []),
    ...people,
  ];
  const self = underwriters.find(person => person.id === user.id || person.name === user.name);
  const close = () => { restoreFocus.current = true; setOpen(false); };
  useEffect(() => {
    if (!open && !saving && restoreFocus.current) {
      button.current?.focus();
      restoreFocus.current = false;
    }
  }, [open, saving]);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const dismiss = (event: MouseEvent) => {
      if (event.target instanceof Node && !popup.current?.contains(event.target) && !button.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { restoreFocus.current = true; setOpen(false); }
    };
    const reposition = () => {
      const rect = button.current?.getBoundingClientRect();
      if (!rect) return;
      const below = window.innerHeight - rect.bottom - 16;
      const above = rect.top - 16;
      const height = Math.min(380, Math.max(below, above));
      setPosition({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - 368)),
        top: below >= height ? rect.bottom + 6 : Math.max(8, rect.top - height - 6),
        maxHeight: Math.max(120, height),
      });
    };
    reposition();
    document.addEventListener("mousedown", dismiss);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      document.removeEventListener("mousedown", dismiss);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open]);
  const assign = async (id: string | null) => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onAssign(row, id);
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The treaty could not be assigned.");
    } finally {
      setSaving(false);
    }
  };
  return <>
    <button ref={button} type="button" className="owner owner-picker-trigger"
      aria-label={`Assign owner for ${row.treatyName}: ${ownerName}`}
      aria-haspopup="listbox" aria-expanded={open} disabled={user.role !== "Treaty Underwriter" || saving}
      onClick={() => { setQuery(""); setActive(0); setError(""); setOpen(value => !value); }}>
      <span aria-hidden="true">{ownerName === "Unassigned" ? <UserRound size={13} /> :
        ownerName.split(/\s+/).slice(0, 2).map(part => part[0]).join("")}</span>
      {ownerName}<ChevronDown size={13} />
    </button>
    {open && createPortal(<div ref={popup} className="owner-picker-popover" style={position} aria-busy={saving}>
      <label className="owner-picker-search"><Search size={16} aria-hidden="true" />
        <input ref={input} role="combobox" aria-label="Search underwriters" placeholder="Search names or email"
          aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={options.length ? `${listId}-${active}` : undefined} value={query} disabled={saving}
          onChange={event => { setQuery(event.target.value); setActive(0); }}
          onKeyDown={event => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (!options.length) return;
              setActive(index => (index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (options[active]) void assign(options[active].id);
            } else if (event.key === "Tab") setOpen(false);
          }} />
      </label>
      {self && <button type="button" className="owner-picker-self" disabled={saving} onClick={() => void assign(self.id)}>Assign to me</button>}
      <div role="listbox" id={listId} aria-label="Treaty owner" className="owner-picker-options">
        {options.map((person, index) => <button type="button" role="option" id={`${listId}-${index}`}
          key={person.id ?? "unassigned"} disabled={saving}
          aria-selected={(person.id !== null && person.id === row.ownerId) || person.name === ownerName}
          className={active === index ? "is-active" : ""} onMouseEnter={() => setActive(index)}
          onClick={() => void assign(person.id)}>
          <span className="owner-picker-avatar" aria-hidden="true">{person.initials || <UserRound size={16} />}</span>
          <span><strong>{person.name}</strong>{person.email && <small>{person.email}</small>}</span>
        </button>)}
      </div>
      {!people.length && <p className="owner-picker-message">No matching underwriters.</p>}
      {saving && <p className="owner-picker-message" role="status">Saving assignment...</p>}
      {error && <p className="owner-picker-error" role="alert">{error}</p>}
    </div>, document.body)}
  </>;
}
