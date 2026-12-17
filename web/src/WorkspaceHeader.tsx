import { useEffect, useId, useRef, useState } from "react";
import type { CareerHistorySectionKey } from "@core/career-history";
import { nowLine, workspaceFacts } from "@core/home-workspace";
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

/** The role you're in now, a few facts, and the ways to add to your career. */
export function WorkspaceHeader({
  roles,
  now,
  onStart,
  onOpenRole,
}: {
  roles: WorkMapRole[];
  now: Date;
  onStart: (action: CareerHistorySectionKey | "import") => void;
  onOpenRole: (id: string) => void;
}) {
  const line = nowLine(roles);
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

  if (!line) return null;
  const { role, current, moreCurrent } = line;
  const name = [role.title.trim(), role.organization.trim()].filter(Boolean).join(" · ") || "Role";
  // The next most recently started of the other current roles.
  const nextCurrent = roles
    .filter((other) => other.isCurrent && other.id !== role.id)
    .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  const tenure = facts.tenure.trim();

  return (
    <section className="home-ws-card home-ws-header" aria-label={current ? "Current role" : "Last role"} data-tour="overview">
      <div className="home-ws-header-now">
        <span className="home-ws-header-label">{current ? "Now" : "Last"}</span>
        <span className="home-ws-header-role">{name}</span>
        {moreCurrent > 0 && nextCurrent ? (
          <button type="button" className="home-ws-link" onClick={() => onOpenRole(nextCurrent.id)}>
            {`and ${moreCurrent} more current`}
          </button>
        ) : null}
      </div>
      <ul className="home-ws-header-facts" aria-label="Career facts">
        {facts.jobs > 0 || facts.schools === 0 ? <li className="home-ws-fact">{count(facts.jobs, "job", "jobs")}</li> : null}
        {tenure && tenure !== "—" ? <li className="home-ws-fact">{`${tenure} working`}</li> : null}
        {facts.places > 0 ? <li className="home-ws-fact">{count(facts.places, "place", "places")}</li> : null}
        {facts.schools > 0 ? <li className="home-ws-fact">{count(facts.schools, "school", "schools")}</li> : null}
      </ul>
      <div className="home-ws-header-actions">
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
    </section>
  );
}
