import { useEffect, useId, useRef, useState } from "react";
import type { CareerHistorySectionKey } from "@core/career-history";
import { workspaceFacts } from "@core/home-workspace";
import type { WorkMapRole } from "@core/work-map";
import { ChevronDown, FileText, Plus } from "lucide-react";
import "./home-workspace.css";

const ADD_KINDS: Array<{ kind: CareerHistorySectionKey; label: string }> = [
  { kind: "job", label: "Job" },
  { kind: "internship", label: "Internship" },
  { kind: "school", label: "School" },
];

function count(value: number, one: string, many: string): string {
  return `${value} ${value === 1 ? one : many}`;
}

/** Home's title, a few facts, and the ways to add to your career. */
export function WorkspaceHeader({
  roles,
  now,
  onStart,
}: {
  roles: WorkMapRole[];
  now: Date;
  onStart: (action: CareerHistorySectionKey | "import") => void;
}) {
  const facts = workspaceFacts(roles, now);
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }
    function onPointer(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  const tenure = facts.tenure.trim();
  const factList = [
    facts.jobs > 0 || facts.schools === 0 ? count(facts.jobs, "job", "jobs") : null,
    tenure && tenure !== "—" ? `${tenure} working` : null,
    facts.places > 0 ? count(facts.places, "place", "places") : null,
    facts.schools > 0 ? count(facts.schools, "school", "schools") : null,
  ].filter((fact): fact is string => fact !== null);

  return (
    <header className="home-ws-titlebar" aria-label="Home">
      <h1 className="home-ws-title">Home</h1>
      <ul className="home-ws-titlebar-facts" aria-label="Career facts">
        {factList.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
      <div className="home-ws-titlebar-actions">
        <button type="button" className="home-ws-button" onClick={() => onStart("import")}>
          <FileText size={14} aria-hidden="true" /> Import resume
        </button>
        <div
          className="home-ws-add"
          ref={wrapRef}
          onBlur={(event) => {
            // Focus left the button and its list: the list closes.
            if (!wrapRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
          }}
        >
          <button
            ref={triggerRef}
            type="button"
            className="home-ws-button is-primary"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            onClick={() => setOpen(!open)}
          >
            <Plus size={14} aria-hidden="true" /> Add role <ChevronDown size={13} aria-hidden="true" />
          </button>
          {open ? (
            // Pressing a choice doesn't move focus first, so the list stays open for the click.
            <div className="home-ws-add-menu" id={menuId} onMouseDown={(event) => event.preventDefault()}>
              {ADD_KINDS.map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onStart(item.kind);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
