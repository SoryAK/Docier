import { newId } from "./new-id";
import { useEffect, useRef, useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { formatHistoryPeriod } from "@core/career-history";
import type { HomeNextStep, HomeNextStepKind } from "@core/home-next-steps";
import { endBeforeStart, readMonthInput } from "@core/month-input";
import type { WorkMapRole } from "@core/work-map";
import { PlaceInput } from "./CareerHistoryCard";
import type { PlaceHit } from "./place-search";
import { usePlaceSuggestions } from "./use-place-suggestions";
import "./career-history-card.css";
import "./home-workspace.css";

/** The kinds this dialog walks; the others open the role. */
export const DIALOG_KINDS: HomeNextStepKind[] = ["story", "skills", "workplace", "current"];

/** What was typed or chosen for one role. */
/** A chosen place, with the id its pin keeps across retries so it is added once. */
type Pinned = PlaceHit & { id: string };
type Answer = { text: string; pinned: Pinned | null };

/** The kinds answered in one text box; workplace and current have their own controls. */
type Field = {
  label: string;
  description?: string;
  /** Whether the answer is filled in, so Save and next can turn on. */
  ready: (text: string) => boolean;
  /** True when it all saved; "partly" when something changed but the rest must be tried again. */
  save: (role: WorkMapRole, answer: Answer) => Promise<boolean | "partly">;
};

async function sendJson(path: string, method: string, body?: unknown): Promise<boolean> {
  try {
    const response = await fetch(path, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function roleUrl(roleId: string): string {
  return `/api/work-map/roles/${encodeURIComponent(roleId)}`;
}

function localToday(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function putDetails(roleId: string, body: Record<string, unknown>): Promise<boolean> {
  return sendJson(`${roleUrl(roleId)}/details`, "PUT", body);
}

const FIELDS: Partial<Record<HomeNextStepKind, Field>> = {
  story: {
    label: "What you did",
    ready: (text) => text.trim() !== "",
    save: (role, { text }) => putDetails(role.id, { summary: text.trim() }),
  },
  skills: {
    label: "Skills",
    description: "Separate them with commas.",
    ready: (text) => splitSkills(text).length > 0,
    save: (role, { text }) => putDetails(role.id, { skills: splitSkills(text) }),
  },
  workplace: {
    label: "Workplace",
    ready: (text) => text.trim() !== "",
    async save(role, { text, pinned }) {
      const place = text.trim();
      if (!(await sendJson(roleUrl(role.id), "PUT", { locationLabel: place }))) return false;
      if (pinned && pinned.address === text) {
        // A pin that fails fails the save: the answer and the chosen place stay, to try again,
        // and Home still hears that the workplace itself changed.
        const pinnedOk = await sendJson(`${roleUrl(role.id)}/locations`, "POST", {
          kind: "primary",
          id: pinned.id,
          label: role.organization.trim() || pinned.label,
          address: pinned.address,
          latitude: pinned.latitude,
          longitude: pinned.longitude,
        });
        return pinnedOk ? true : "partly";
      }
      return true;
    },
  },
};

function splitSkills(text: string): string[] {
  return text
    .split(",")
    .map((skill) => skill.trim())
    .filter(Boolean);
}

/** Walks a step's roles one at a time, saving each answer where Role settings keeps it. */
export function StepDialog({
  step,
  roles,
  onSaved,
  onClose,
}: {
  step: HomeNextStep;
  roles: WorkMapRole[];
  onSaved: () => void;
  /** `finished` when a save reached the walk's end, not a skip and not a close partway. */
  onClose: (finished?: boolean) => void;
}) {
  // The walk keeps the list it opened with, even as Home reloads and the step shrinks.
  const walk = useRef(step.roleIds).current;
  const title = useRef(step.label).current;
  const field = FIELDS[step.kind];
  const [start, setIndex] = useState(0);
  const [text, setText] = useState("");
  // The suggestion chosen for Workplace, so the role lands on the map; typing again lets it go.
  const [pinned, setPinned] = useState<Pinned | null>(null);
  // For "Still in this role?": whether it ended, and the month it ended.
  const [ended, setEnded] = useState(false);
  const placeHits = usePlaceSuggestions(step.kind === "workplace" && !(pinned && pinned.address === text) ? text : "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // A role deleted while the dialog is open is skipped, as if Skip were pressed.
  let index = start;
  while (index < walk.length && !roles.some((item) => item.id === walk[index])) index++;
  const role = roles.find((item) => item.id === walk[index]);
  // The draft belongs to one role: skipping past a deleted one starts the next one blank.
  const [draftFor, setDraftFor] = useState(role?.id);
  if (role && draftFor !== role.id) {
    setDraftFor(role.id);
    setText("");
    setPinned(null);
    setEnded(false);
    setError("");
  }
  // The role on screen now, for a save that started on another.
  const currentRole = useRef(role?.id);
  currentRole.current = role?.id;
  // Whether this dialog is still open: a save that lands after it closed mustn't close a newer one.
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  // The newest roles, for a save that finishes after they reloaded.
  const rolesNow = useRef(roles);
  rolesNow.current = roles;

  /** `saved` when a save moved the walk on, so its end counts as finishing it. */
  function next(saved = false) {
    setText("");
    setPinned(null);
    setEnded(false);
    setError("");
    // The walk ends at its last role that still exists, so deleted roles after it don't hold it open.
    const later = walk.findIndex((id, at) => at > index && rolesNow.current.some((item) => item.id === id));
    if (later === -1) onClose(saved);
    else setIndex(later);
  }

  // Each role starts with focus on its field, or its first button, never on a button that went away.
  const answerRef = useRef<HTMLDivElement>(null);
  const roleId = role?.id;
  useEffect(() => {
    if (!roleId) return;
    answerRef.current?.querySelector<HTMLElement>("textarea, input, button:not(:disabled)")?.focus();
  }, [roleId]);

  // Nothing left to walk once every remaining role is gone.
  useEffect(() => {
    if (!role) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  /** `partly`: something saved, the rest must be tried again. `changed`: the role changed elsewhere first. */
  async function saveRole(write: () => Promise<boolean | "partly" | "changed">) {
    if (saving) return;
    const savingFor = role?.id;
    setSaving(true);
    setError("");
    const result = await write();
    const changed = result !== false;
    if (!live.current) {
      // Closed while saving: Home still reloads what was saved, and nothing else moves.
      if (changed) onSaved();
      return;
    }
    setSaving(false);
    if (savingFor !== currentRole.current) {
      // The role was deleted while saving and the walk has moved on: its result isn't the next role's.
      if (changed) onSaved();
      return;
    }
    if (result === "changed") {
      onSaved();
      setError("This role changed since you opened it. Check it again.");
      return;
    }
    if (result !== true) {
      if (changed) onSaved();
      setError("That couldn't be saved. Try again.");
      return;
    }
    onSaved();
    next(true);
  }

  function save() {
    if (!role) return;
    if (step.kind === "current") return saveEnd(role);
    if (!field || !field.ready(text)) return;
    return saveRole(() => field.save(role, { text, pinned }));
  }

  function saveEnd(current: WorkMapRole) {
    const end = readMonthInput(text);
    if (end === null || end === "") {
      setError("Write the end as a month and year, like March 2019.");
      return;
    }
    if (endBeforeStart(current.startDate, end)) {
      setError("The end can't be before the start.");
      return;
    }
    return saveRole(() => sendJson(roleUrl(current.id), "PUT", { isCurrent: false, endDate: end }));
  }

  function confirmCurrent(current: WorkMapRole) {
    return saveRole(async () => {
      // The answer is about the role as shown; if it changed since, the server says so and Home reloads it.
      const response = await fetch(`${roleUrl(current.id)}/current-confirmed`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ date: localToday(), seenRevision: current.datesRevision }),
      }).catch(() => null);
      if (response?.status === 409) return "changed";
      return Boolean(response?.ok);
    });
  }

  if (!role || (step.kind !== "current" && !field)) return null;
  const name = role.title || role.organization;
  const period = formatHistoryPeriod(role.startDate, role.endDate, role.isCurrent);
  const where = [role.organization, period].filter(Boolean).join(" · ");
  const asking = step.kind === "current";
  const blocked = saving || (asking ? text.trim() === "" : !field?.ready(text));

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      width={520}
      purpose="form"
    >
      <Layout
        padding={4}
        header={<DialogHeader title={title} onOpenChange={() => onClose()} hasDivider={false} />}
        content={
          <LayoutContent label={title}>
            <VStack gap={3}>
              <div
                className="step-dialog-bar"
                role="progressbar"
                aria-label="Roles done"
                aria-valuemin={1}
                aria-valuemax={walk.length}
                aria-valuenow={index + 1}
              >
                <span style={{ width: `${((index + 1) / walk.length) * 100}%` }} />
              </div>
              <p className="step-dialog-progress">
                {index + 1} of {walk.length} · {name}
              </p>
              {where ? <p className="step-dialog-where">{where}</p> : null}
              {error ? <Banner status="error" title={error} container="section" collapsible={false} role="alert" /> : null}
              <div ref={answerRef}>
              {asking ? (
                <VStack gap={2} key={role.id}>
                  <p className="step-dialog-question">Still in this role?</p>
                  <HStack gap={2} vAlign="center">
                    <Button label="Yes, still here" variant="secondary" isDisabled={saving} onClick={() => void confirmCurrent(role)} />
                    <Button label="It ended" variant={ended ? "primary" : "secondary"} isDisabled={saving} onClick={() => setEnded(true)} />
                  </HStack>
                  {ended ? <TextInput label="Ended" placeholder="e.g. March 2019" value={text} onChange={setText} /> : null}
                </VStack>
              ) : step.kind === "workplace" ? (
                <PlaceInput
                  key={role.id}
                  label={field!.label}
                  value={text}
                  hits={placeHits}
                  onChange={setText}
                  onChoose={(hit) => {
                    setPinned({ ...hit, id: newId() });
                    setText(hit.address);
                  }}
                />
              ) : (
                <TextArea key={role.id} label={field!.label} description={field!.description} value={text} onChange={setText} />
              )}
              </div>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} vAlign="center" hAlign="between">
              <Button label="Done for now" variant="ghost" onClick={() => onClose()} />
              <HStack gap={2} vAlign="center">
                <Button label="Skip" variant="secondary" isDisabled={saving} onClick={() => next()} />
                {!asking || ended ? (
                  <Button label="Save and next" variant="primary" isDisabled={blocked} onClick={() => void save()} />
                ) : null}
              </HStack>
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
