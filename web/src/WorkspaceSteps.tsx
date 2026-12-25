import { useEffect, useId, useRef, useState } from "react";
import { notNowUntil, type HomeNextStep, type HomeNextStepKind } from "@core/home-next-steps";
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
import type { WorkMapRole } from "@core/work-map";
import { DIALOG_KINDS, StepDialog } from "./StepDialog";
import { HomePanel, type PanelControls } from "./HomePanel";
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

/** Said when setting a step aside fails; the step stays. */
const SET_ASIDE_FAILED = "That step couldn't be set aside. Try again.";

/** What to add next, most useful first, each with why. Gone once nothing is missing. */
export function WorkspaceSteps({
  steps,
  roles,
  onRolesChanged,
  setAside,
  onSetAside,
  onBringBack,
  onSelect,
  onPlaced,
  panel,
  onHeldChange,
  onDialogChange,
}: {
  steps: HomeNextStep[];
  roles: WorkMapRole[];
  /** After a step's dialog saved a role, so Home reloads its roles. */
  onRolesChanged: () => void;
  /** Steps with something to do that are set aside, in step order. */
  setAside: Array<{ step: HomeNextStep; until: string | null }>;
  /** Resolves whether it worked, so a failure can say so. */
  onSetAside: (kind: HomeNextStepKind, until: string | null) => Promise<boolean>;
  onBringBack: (kind: HomeNextStepKind) => Promise<boolean>;
  onSelect: (id: string) => void;
  onPlaced: (unknown: string[]) => void;
  /** On Home: fold, fill and close. */
  panel?: PanelControls;
  /** Whether a walk or an open step dialog needs the card kept, so Home keeps it while the list is empty. */
  onHeldChange?: (held: boolean) => void;
  /** Whether a step dialog is open; false again when the card goes, so Home can hold its layout while one is. */
  onDialogChange?: (open: boolean) => void;
}) {
  const [all, setAll] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [note, setNote] = useState("");
  const listId = useId();
  const asideId = useId();
  const [showAside, setShowAside] = useState(false);
  const [dialogStep, setDialogStep] = useState<HomeNextStep | null>(null);
  const [menuFor, setMenuFor] = useState<HomeNextStepKind | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const actionButtons = useRef(new Map<HomeNextStepKind, HTMLButtonElement>());
  const menuButtons = useRef(new Map<HomeNextStepKind, HTMLButtonElement>());
  // The step whose dialog just closed, so focus can come back to it once Home has reloaded.
  const [returnTo, setReturnTo] = useState<HomeNextStepKind | null>(null);
  const restored = useRef<HomeNextStepKind | null>(null);
  // Set when a save finishes the only step left, so the card stays to say so and keep focus.
  // Steps that are really there again clear it: newer roles that still lack something, or another kind of step.
  // The step just finished can linger until the roles reload, so it alone doesn't count.
  const [walked, setWalked] = useState(false);
  const savedHere = useRef(false);
  const closedOn = useRef<{ roles: WorkMapRole[]; kind: HomeNextStepKind } | null>(null);
  if (
    walked &&
    steps.length > 0 &&
    (roles !== closedOn.current?.roles || steps.some((step) => step.kind !== closedOn.current?.kind))
  ) {
    setWalked(false);
  }

  const held = walked || dialogStep !== null;
  useEffect(() => {
    onHeldChange?.(held);
  }, [held, onHeldChange]);
  const dialogOpen = dialogStep !== null;
  useEffect(() => {
    if (!dialogOpen) return;
    onDialogChange?.(true);
    return () => onDialogChange?.(false);
  }, [dialogOpen, onDialogChange]);

  useEffect(() => {
    if (!menuFor) return;
    function onDown(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuFor(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        // Taken here, so a filled panel isn't also restored.
        event.preventDefault();
        menuButtons.current.get(menuFor!)?.focus();
        setMenuFor(null);
      }
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuFor]);

  // After the dialog closes, focus goes back to the step's button, or the heading once it is gone.
  useEffect(() => {
    if (dialogStep || !returnTo) return;
    restored.current = returnTo;
    setReturnTo(null);
    (actionButtons.current.get(returnTo) ?? headingRef.current)?.focus();
  }, [dialogStep, returnTo]);

  // A step that finished while the dialog was closing takes its button with it.
  useEffect(() => {
    const kind = restored.current;
    if (!kind) return;
    const button = actionButtons.current.get(kind);
    if (button && document.activeElement === button) return;
    if (!document.activeElement || document.activeElement === document.body) headingRef.current?.focus();
    if (!button) restored.current = null;
  }, [steps, setAside]);

  function localToday(): string {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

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

  const allDone = steps.length === 0 && setAside.length === 0;
  // An open dialog stays, even when a reload empties the list while its save is on its way.
  if (allDone && !walked && !dialogStep) return null;
  return (
    <HomePanel
      title="Next steps"
      className="home-ws-steps"
      panel={panel}
      headingRef={headingRef}
      tools={
        <>
          {steps.length > 0 ? <span className="home-ws-count">{steps.length}</span> : null}
          {steps.length > FIRST_STEPS ? (
            <button type="button" className="home-ws-link" aria-expanded={all} aria-controls={listId} onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `Show all ${steps.length}`}
            </button>
          ) : null}
        </>
      }
    >
      <ul id={listId} className="home-ws-steps-list">
        {(all ? steps : steps.slice(0, FIRST_STEPS)).map((step) => {
          const Mark = KIND_ICON[step.kind];
          return (
            <li key={step.kind} className="home-ws-step">
              <span className={`home-ws-step-tile is-${step.kind}`} aria-hidden="true">
                <Mark size={14} />
              </span>
              <div className="home-ws-step-text">
                <button
                  type="button"
                  className="home-ws-step-action"
                  ref={(node) => {
                    if (node) actionButtons.current.set(step.kind, node);
                    else actionButtons.current.delete(step.kind);
                  }}
                  aria-disabled={step.place && placing ? true : undefined}
                  onClick={() => {
                    if (step.place) void placeRoles();
                    else if (DIALOG_KINDS.includes(step.kind)) setDialogStep(step);
                    else onSelect(step.roleId);
                  }}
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
              <div className="home-ws-step-more" ref={menuFor === step.kind ? menuRef : undefined}>
                <button
                  type="button"
                  className="home-ws-step-menu-button"
                  ref={(node) => {
                    if (node) menuButtons.current.set(step.kind, node);
                    else menuButtons.current.delete(step.kind);
                  }}
                  aria-label={`More for ${step.label}`}
                  aria-haspopup="menu"
                  aria-expanded={menuFor === step.kind}
                  onClick={() => setMenuFor(menuFor === step.kind ? null : step.kind)}
                >
                  <span aria-hidden="true">⋯</span>
                </button>
                {menuFor === step.kind ? (
                  <div className="home-ws-step-menu" role="menu" aria-label={`More for ${step.label}`}>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuFor(null);
                        headingRef.current?.focus();
                        setNote("");
                        void onSetAside(step.kind, notNowUntil(localToday())).then((ok) => {
                          if (!ok) setNote(SET_ASIDE_FAILED);
                        });
                      }}
                    >
                      <span>Not now</span>
                      <span className="home-ws-step-menu-hint">Hidden for 30 days</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuFor(null);
                        headingRef.current?.focus();
                        setNote("");
                        void onSetAside(step.kind, null).then((ok) => {
                          if (!ok) setNote(SET_ASIDE_FAILED);
                        });
                      }}
                    >
                      <span>Don't suggest this again</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {setAside.length > 0 ? (
        <footer className="home-ws-steps-aside">
          <p className="home-ws-steps-aside-line">
            <span>
              {setAside.length} {setAside.length === 1 ? "step" : "steps"} set aside
            </span>
            <span aria-hidden="true"> · </span>
            <button
              type="button"
              className="home-ws-link"
              aria-expanded={showAside}
              aria-controls={asideId}
              onClick={() => setShowAside(!showAside)}
            >
              Show
            </button>
          </p>
          {showAside ? (
            <ul id={asideId} className="home-ws-steps-aside-list">
              {setAside.map(({ step }) => (
                <li key={step.kind} className="home-ws-steps-aside-item">
                  <span>{step.label}</span>
                  <button type="button" className="home-ws-link" onClick={() => {
                      headingRef.current?.focus();
                      setNote("");
                      void onBringBack(step.kind).then((ok) => {
                        if (!ok) setNote("That step couldn't be brought back. Try again.");
                      });
                    }}>
                    Bring back
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </footer>
      ) : null}
      <p className="home-ws-steps-note" role="status">
        {note || (allDone && walked ? "That was the last next step." : "")}
      </p>
      {dialogStep ? (
        <StepDialog step={dialogStep} roles={roles} onSaved={() => {
            savedHere.current = true;
            onRolesChanged();
          }} onClose={(finished) => {
            // The list may have reloaded already, without this step, or not yet, with only this step.
            if (finished && savedHere.current && setAside.length === 0 && steps.every((step) => step.kind === dialogStep.kind)) {
              closedOn.current = { roles, kind: dialogStep.kind };
              setWalked(true);
            }
            savedHere.current = false;
            setReturnTo(dialogStep.kind);
            setDialogStep(null);
          }} />
      ) : null}
    </HomePanel>
  );
}
