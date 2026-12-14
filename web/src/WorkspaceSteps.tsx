import { useId, useState } from "react";
import type { HomeNextStep, HomeNextStepKind } from "@core/home-next-steps";
import {
  Building2,
  CircleHelp,
  Flag,
  ImageIcon,
  MapPin,
  PenLine,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import "./home-workspace.css";

/** How many next steps show before "Show all". */
const FIRST_STEPS = 3;

const KIND_ICON: Record<HomeNextStepKind, LucideIcon> = {
  current: CircleHelp,
  story: PenLine,
  map: MapPin,
  workplace: Building2,
  skills: Sparkles,
  photo: ImageIcon,
  milestones: Flag,
};

/** What to add next, most useful first, each with why. Gone once nothing is missing. */
export function WorkspaceSteps({
  steps,
  onSelect,
  onPlaced,
}: {
  steps: HomeNextStep[];
  onSelect: (id: string) => void;
  onPlaced: (unknown: string[]) => void;
}) {
  const [all, setAll] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [note, setNote] = useState("");
  const listId = useId();

  async function placeRoles() {
    if (placing) return;
    setPlacing(true);
    setNote("");
    try {
      const response = await fetch("/api/work-map/place-roles", { method: "POST" });
      if (!response.ok) throw new Error("place-roles");
      const result = (await response.json()) as { placed: string[]; unknown: string[]; failed: string[] };
      if (result.failed.length > 0) setNote("Some places couldn't be looked up. Check your connection and try again.");
      else if (result.unknown.length > 0) setNote("Some places weren't found. Open the role to add its workplace.");
      onPlaced(result.unknown);
    } catch {
      setNote("The places couldn't be looked up. Try again.");
    } finally {
      setPlacing(false);
    }
  }

  if (steps.length === 0) return null;
  return (
    <section className="home-ws-card home-ws-steps" aria-label="Next steps">
      <header className="home-ws-steps-head">
        <h2 className="home-ws-title">Next steps</h2>
        <span className="home-ws-count">{steps.length}</span>
        {steps.length > FIRST_STEPS ? (
          <button type="button" className="home-ws-link" aria-expanded={all} aria-controls={listId} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${steps.length}`}
          </button>
        ) : null}
      </header>
      <ul id={listId} className="home-ws-steps-list">
        {(all ? steps : steps.slice(0, FIRST_STEPS)).map((step) => {
          const Mark = KIND_ICON[step.kind];
          return (
            <li key={step.label} className="home-ws-step">
              <span className={`home-ws-step-tile is-${step.kind}`} aria-hidden="true">
                <Mark size={14} />
              </span>
              <div className="home-ws-step-text">
                <button
                  type="button"
                  className="home-ws-step-action"
                  aria-disabled={step.place && placing ? true : undefined}
                  onClick={() => (step.place ? void placeRoles() : onSelect(step.roleId))}
                >
                  <span>{step.place && placing ? "Finding places…" : step.label}</span>
                  {step.place ? (
                    <MapPin className="home-ws-step-go" size={14} aria-hidden="true" />
                  ) : (
                    <span className="home-ws-step-go" aria-hidden="true">›</span>
                  )}
                </button>
                <p className="home-ws-step-reason">{step.reason}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="home-ws-steps-note" role="status">
        {note}
      </p>
    </section>
  );
}
