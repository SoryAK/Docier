import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { clashesFor, hasLaterInSeries, INTERVIEW_KINDS, readScheduleDate, scheduleItems, type ScheduleFeed } from "@core/home-schedule";
import { isOvernight, prepareRepeat, shiftTimes } from "@core/role-shifts";

const NEW_PLAN = "__new-plan__";

/** The error banner every schedule form shows inside its dialog. */
export function FormError({ message }: { message: string | null }) {
  return message ? <Banner status="error" title={message} container="section" collapsible={false} role="alert" /> : null;
}

/** A way to remove, when Remove offers more than one. */
type RemoveChoice = { label: string; onChoose: () => void };

/** The Remove confirmation every schedule form uses. With `choices`, it asks which to remove instead. */
export function RemoveConfirm({
  title,
  isOpen,
  onClose,
  onRemove,
  choices,
}: {
  title: string;
  isOpen: boolean;
  onClose: () => void;
  onRemove: () => void;
  choices?: RemoveChoice[];
}) {
  if (choices) return <RemoveChoices title={title} isOpen={isOpen} onClose={onClose} choices={choices} />;
  return (
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={title}
      description="This cannot be undone."
      actionLabel="Remove"
      onAction={onRemove}
    />
  );
}

/** The Remove question with a button for each way to remove, beside Cancel. */
function RemoveChoices({ title, isOpen, onClose, choices }: { title: string; isOpen: boolean; onClose: () => void; choices: RemoveChoice[] }) {
  const titleId = useId();
  const descriptionId = useId();
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={400}
      purpose="form"
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
    >
      <Layout
        content={
          <LayoutContent>
            <Heading level={2} id={titleId}>
              {title}
            </Heading>
            <Text type="body" color="secondary" id={descriptionId}>
              This cannot be undone.
            </Text>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} vAlign="center">
              <Button label="Cancel" variant="ghost" onClick={onClose} data-autofocus />
              {choices.map((choice) => (
                <Button key={choice.label} label={choice.label} variant="destructive" onClick={choice.onChoose} />
              ))}
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

/**
 * The guard every schedule form shares: one save or removal at a time. It stays held after a success, until the form opens again.
 * `onSaving` hears when a save or removal starts and when it lands, even if the form has gone by then.
 */
export function useSaveGuard(onSaving?: (saving: boolean) => void) {
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const report = useRef(onSaving);
  report.current = onSaving;
  return {
    saving,
    busy,
    report,
    start() {
      busy.current = true;
      setSaving(true);
    },
    release() {
      busy.current = false;
      setSaving(false);
    },
  };
}

/** What ＋ adds: the three kinds the add form offers. Interviews and offers are added on their application. */
export type AddKind = "event" | "shift" | "task";
const ADD_KINDS: Array<{ value: AddKind; label: string }> = [
  { value: "event", label: "Event" },
  { value: "shift", label: "Shift" },
  { value: "task", label: "Task" },
];

/** Event · Shift · Task, at the top of a new item's form: switching keeps the dialog's place. */
// Set by an arrow key: the next form's tabs take the keyboard when they appear.
let kindTabsTakeFocus = false;

/** Whether the form around these tabs has a save under way. */
const FormSaving = createContext(false);

/** While the form's save is under way the tabs are locked: the form being saved stays the one that is open. */
export function KindTabs({ value, onChange }: { value: AddKind; onChange: (kind: AddKind) => void }) {
  const disabled = useContext(FormSaving);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  // Each kind's form is its own dialog: the one opened by an arrow key starts on its tab.
  const [takeFocus] = useState(() => {
    const take = kindTabsTakeFocus;
    kindTabsTakeFocus = false;
    return take;
  });
  return (
    <div role="tablist" aria-label="Kind" className="sched-kinds">
      {ADD_KINDS.map((kind, index) => (
        <button
          key={kind.value}
          ref={(node) => {
            tabs.current[index] = node;
          }}
          type="button"
          role="tab"
          className="sched-kind"
          aria-selected={kind.value === value}
          disabled={disabled && kind.value !== value}
          tabIndex={kind.value === value ? 0 : -1}
          data-autofocus={takeFocus && kind.value === value ? true : undefined}
          onClick={() => {
            if (kind.value !== value && !disabled) onChange(kind.value);
          }}
          onKeyDown={(event) => {
            const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
            if (!by || disabled) return;
            event.preventDefault();
            const next = (index + by + ADD_KINDS.length) % ADD_KINDS.length;
            kindTabsTakeFocus = true;
            onChange(ADD_KINDS[next]!.value);
          }}
        >
          {kind.label}
        </button>
      ))}
    </div>
  );
}

/** The dialog every schedule form sits in: header, Remove (when changing), Cancel and Save. */
export function FormDialog({
  title,
  label,
  isOpen,
  onClose,
  saving,
  canSave = true,
  saveHeld = false,
  closeLabel = "Cancel",
  removeTitle,
  removeChoices,
  removing,
  onRemoving,
  onRemove,
  onSave,
  width = 440,
  kinds,
  children,
}: {
  title: string;
  label: string;
  isOpen: boolean;
  onClose: () => void;
  saving: boolean;
  canSave?: boolean;
  /** Save shows but waits, e.g. while a part of the form is saved on its own. */
  saveHeld?: boolean;
  closeLabel?: string;
  /** Set when changing a stored record: the question Remove asks. */
  removeTitle?: string;
  /** Set when Remove offers more than one way to remove. */
  removeChoices?: RemoveChoice[];
  removing: boolean;
  onRemoving: (next: boolean) => void;
  onRemove: () => void;
  onSave: () => void;
  /** How wide the window is; a form with fields side by side asks for more. */
  width?: number;
  /** Event · Shift · Task, when adding from Schedule. */
  kinds?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <Dialog
        isOpen={isOpen}
        onOpenChange={(next) => {
          // Like Cancel, closing waits for a save or removal under way: its answer would land on the next form.
          if (!next && !saving) onClose();
        }}
        width={width}
        purpose="form"
      >
        <Layout
          padding={4}
          header={
            <DialogHeader
              title={title}
              onOpenChange={() => {
                if (!saving) onClose();
              }}
              hasDivider={false}
            />
          }
          content={
            <LayoutContent label={label}>
              {/* Room at the edges, so the last field's outline isn't cut off where the form scrolls. */}
              <div className="sched-form-body">
                <FormSaving.Provider value={saving}>{kinds}</FormSaving.Provider>
                {children}
              </div>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} vAlign="center">
                {removeTitle !== undefined ? <Button label="Remove" variant="secondary" isDisabled={saving} onClick={() => onRemoving(true)} /> : null}
                <Button label={closeLabel} variant="secondary" isDisabled={saving} onClick={onClose} />
                {canSave ? <Button label="Save" variant="primary" isDisabled={saving || saveHeld} onClick={onSave} /> : null}
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
      <RemoveConfirm title={removeTitle ?? ""} isOpen={removing} onClose={() => onRemoving(false)} onRemove={onRemove} choices={removeChoices} />
    </>
  );
}

/** A stored date the date field can't show, such as "12/15/2026"; empty when it reads fine. */
function unreadableDate(stored: string | null | undefined): string {
  return stored?.trim() && !readScheduleDate(stored) ? stored.trim() : "";
}

/**
 * Says what a stored date the field can't show is. The form keeps it as it is until you
 * pick a date or clear it, so changing only the title doesn't lose it.
 */
function KeptDate({ id, value, onClear }: { id: string; value: string; onClear: () => void }) {
  return (
    <small id={id} className="sched-kept-date">
      Saved as “{value}”, which isn't a date Docier can read. It stays until you pick a date.{" "}
      <button type="button" className="sched-link" onClick={onClear}>
        Clear it
      </button>
    </small>
  );
}

/** Saves or removes one record, and reports the outcome. Keeps the guard held on success. */
export async function attempt(
  guard: ReturnType<typeof useSaveGuard>,
  fail: (text: string) => void,
  failure: string | ((error: unknown) => string),
  run: () => Promise<void>,
  done: () => void,
) {
  guard.start();
  const report = guard.report.current;
  report?.(true);
  try {
    try {
      await run();
    } catch (error) {
      fail(typeof failure === "string" ? failure : failure(error));
      guard.release();
      return;
    }
    done();
  } finally {
    report?.(false);
  }
}

type TaskRecord = ScheduleFeed["plans"][number]["tasks"][number];

function findTask(feed: ScheduleFeed, taskId: string): { plan: ScheduleFeed["plans"][number]; task: TaskRecord } | null {
  for (const plan of feed.plans) {
    const task = plan.tasks.find((item) => item.id === taskId);
    if (task) return { plan, task };
  }
  return null;
}

export async function send(url: string, method: string, body?: unknown): Promise<Response> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
    throw new RequestError(`${method} ${url} failed`, typeof body?.error === "string" ? body.error : null);
  }
  return response;
}

/** A refused request, with the error code the server gave. */
export class RequestError extends Error {
  readonly code: string | null;
  constructor(message: string, code: string | null) {
    super(message);
    this.code = code;
  }
}

/** Adds a task, or changes one. The same fields do both. */
export function TaskForm({
  feed,
  editing,
  planId,
  isOpen,
  onClose,
  onSaved,
  onSaving,
  onPicked,
  kinds,
  seed,
  onTitle,
}: {
  feed: ScheduleFeed;
  editing: { taskId: string } | null;
  planId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** When a save or removal starts and when it lands. */
  onSaving?: (saving: boolean) => void;
  /** When a pick is made in one of its choosers, which fires no input event of its own. */
  onPicked?: () => void;
  /** Event · Shift · Task, shown only when adding. */
  kinds?: ReactNode;
  /** What a new task starts with: the title typed under another kind, and the picked day. */
  seed?: { title?: string; day?: string };
  onTitle?: (title: string) => void;
}) {
  const found = editing ? findTask(feed, editing.taskId) : null;
  const choices = feed.plans.filter((plan) => plan.status !== "completed");
  const fixedPlan = found?.plan ?? (planId ? feed.plans.find((plan) => plan.id === planId) : undefined) ?? null;

  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [keptDue, setKeptDue] = useState("");
  const [done, setDone] = useState(false);
  const [plan, setPlan] = useState(NEW_PLAN);
  const [planTitle, setPlanTitle] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const guard = useSaveGuard(onSaving);
  // A plan made by an earlier Save that did not finish. A retry adds to it.
  const [createdPlan, setCreatedPlan] = useState<{ id: string; title: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(found ? found.task.title : (seed?.title ?? ""));
    setDueOn(found ? (readScheduleDate(found.task.due_on)?.day ?? "") : (seed?.day ?? ""));
    setKeptDue(unreadableDate(found?.task.due_on));
    setDone(found?.task.status === "done");
    setPlan(choices[0]?.id ?? NEW_PLAN);
    setPlanTitle("");
    setMessage(null);
    setRemoving(false);
    setCreatedPlan(null);
    guard.release();
    // Reset when the form opens, or opens on another task.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editing?.taskId]);

  async function save() {
    if (guard.busy.current) return;
    if (!title.trim()) {
      setMessage("Give the task a title.");
      return;
    }
    if (!found && !(fixedPlan?.id ?? createdPlan?.id) && plan === NEW_PLAN && !planTitle.trim()) {
      setMessage("Give the new plan a title.");
      return;
    }
    await attempt(
      guard,
      setMessage,
      "Could not save that task.",
      async () => {
        if (found) {
          const status = done ? "done" : found.task.status === "done" ? "todo" : found.task.status;
          await send(`/api/tasks/${found.task.id}`, "PUT", { title: title.trim(), dueOn: dueOn || keptDue, status });
          return;
        }
        let target = fixedPlan?.id ?? createdPlan?.id ?? plan;
        if (target === NEW_PLAN) {
          const made = await send("/api/plans", "POST", { title: planTitle.trim(), outcome: "", horizon: "90 days" });
          target = ((await made.json()) as { plan: { id: string } }).plan.id;
          setCreatedPlan({ id: target, title: planTitle.trim() });
        }
        await send(`/api/plans/${target}/tasks`, "POST", { title: title.trim(), dueOn });
      },
      () => {
        onClose();
        onSaved();
      },
    );
  }

  async function remove() {
    if (!found || guard.busy.current) return;
    setRemoving(false);
    await attempt(guard, setMessage, "Could not remove that task.", () => send(`/api/tasks/${found.task.id}`, "DELETE").then(() => undefined), () => {
      onClose();
      onSaved();
    });
  }

  const planOptions = [...choices.map((item) => ({ value: item.id, label: item.title })), { value: NEW_PLAN, label: "New plan…" }];

  return (
    <FormDialog
      title={found ? "Edit task" : "New task"}
      label="Task"
      isOpen={isOpen}
      onClose={onClose}
      saving={guard.saving}
      removeTitle={found ? `Remove the task "${found.task.title}"?` : undefined}
      removing={removing}
      onRemoving={setRemoving}
      onRemove={() => void remove()}
      onSave={() => void save()}
      width={620}
      kinds={found ? undefined : kinds}
    >
      <VStack gap={3}>
        <FormError message={message} />
        <div className="sched-form-row">
          <TextInput
            label="Title"
            isRequired
            value={title}
            onChange={(next) => {
              setTitle(next);
              onTitle?.(next);
            }}
          />
          <div className="sched-field">
            <label htmlFor="task-due-on">Due date</label>
            <input
              id="task-due-on"
              type="date"
              value={dueOn}
              aria-describedby={keptDue ? "task-due-note task-due-kept" : "task-due-note"}
              onChange={(event) => {
                setDueOn(event.target.value);
                if (event.target.value) setKeptDue("");
              }}
            />
            <small id="task-due-note">A task without a due date won't appear on the schedule.</small>
            {keptDue ? <KeptDate id="task-due-kept" value={keptDue} onClear={() => setKeptDue("")} /> : null}
          </div>
        </div>
        {fixedPlan || createdPlan ? (
          <dl className="sched-fixed">
            <dt>Plan</dt>
            <dd>{fixedPlan?.title ?? createdPlan?.title}</dd>
          </dl>
        ) : (
          <div className="sched-form-row">
            <Selector label="Plan" value={plan} onChange={(next) => {
                onPicked?.();
                setPlan(next);
              }} options={planOptions} />
            {plan === NEW_PLAN ? <TextInput label="Plan title" value={planTitle} onChange={setPlanTitle} /> : null}
          </div>
        )}
        {found ? <CheckboxInput label="Done" value={done} onChange={setDone} /> : null}
      </VStack>
    </FormDialog>
  );
}

const OTHER_KIND = "__other__";
const CLOSED_STAGES = new Set(["withdrawn", "rejected", "declined"]);

/** Whether an application still takes new interviews and offers. */
export function isOpenApplication(stage: string): boolean {
  return !CLOSED_STAGES.has(stage);
}

type ApplicationChoice = { id: string; label: string; organization: string };

function applicationChoice(feed: ScheduleFeed, applicationId: string): ApplicationChoice | null {
  const application = feed.applications.find((item) => item.id === applicationId);
  if (!application) return null;
  const opportunity = feed.opportunities.find((item) => item.id === application.opportunity_id);
  return {
    id: application.id,
    label: `${opportunity?.title ?? ""} · ${opportunity?.organization ?? ""}`,
    organization: opportunity?.organization ?? "",
  };
}

/** The applications an interview or offer can be added to. */
function openApplications(feed: ScheduleFeed): ApplicationChoice[] {
  return feed.applications
    .filter((item) => isOpenApplication(item.stage))
    .map((item) => applicationChoice(feed, item.id))
    .filter((item): item is ApplicationChoice => item !== null);
}

/**
 * Which application an interview or offer form is for: the stored one when changing,
 * the preset one when given, else a choice. `fixed` is shown as text, not a picker.
 */
function useApplicationTarget(feed: ScheduleFeed, storedApplicationId: string | null, presetId: string | undefined) {
  const choices = openApplications(feed);
  const stored = storedApplicationId !== null;
  const fixed: ApplicationChoice | null = stored
    ? (applicationChoice(feed, storedApplicationId) ?? { id: storedApplicationId, label: "Application not found", organization: "" })
    : presetId
      ? applicationChoice(feed, presetId)
      : null;
  const initial = fixed?.id ?? choices[0]?.id ?? "";
  return { choices, fixed, initial, noApplications: !fixed && choices.length === 0 };
}

/** What a datetime-local input can show: `YYYY-MM-DDTHH:mm`, or nothing. */
function dateTimeValue(stored: string): string {
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(stored)) return stored;
  const when = readScheduleDate(stored);
  return when?.time ? `${when.day}T${when.time}` : "";
}

function ApplicationField({
  fixed,
  choices,
  value,
  onChange,
}: {
  fixed: ApplicationChoice | null;
  choices: ApplicationChoice[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (fixed) {
    return (
      <dl className="sched-fixed">
        <dt>Application</dt>
        <dd>{fixed.label}</dd>
      </dl>
    );
  }
  return <Selector label="Application" value={value} onChange={onChange} options={choices.map((item) => ({ value: item.id, label: item.label }))} />;
}

function NoApplications({ onOpenOpportunities }: { onOpenOpportunities: () => void }) {
  return (
    <VStack gap={3}>
      <p>Start an application on Opportunities first</p>
      <Button label="Open Opportunities" variant="secondary" onClick={onOpenOpportunities} />
    </VStack>
  );
}

/** Adds an interview, or changes one. The same fields do both. */
export function InterviewForm({
  feed,
  editing,
  applicationId,
  isOpen,
  onClose,
  onSaved,
  onSaving,
  onPicked,
  onOpenOpportunities,
}: {
  feed: ScheduleFeed;
  editing: { interviewId: string } | null;
  applicationId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** When a save or removal starts and when it lands. */
  onSaving?: (saving: boolean) => void;
  /** When a pick is made in one of its choosers, which fires no input event of its own. */
  onPicked?: () => void;
  onOpenOpportunities: () => void;
}) {
  const found = editing ? (feed.interviews.find((item) => item.id === editing.interviewId) ?? null) : null;
  const target = useApplicationTarget(feed, found?.application_id ?? null, applicationId);

  const [application, setApplication] = useState("");
  const [kind, setKind] = useState(INTERVIEW_KINDS[0]!.value);
  const [kindName, setKindName] = useState("");
  const [at, setAt] = useState("");
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const guard = useSaveGuard(onSaving);

  useEffect(() => {
    if (!isOpen) return;
    setApplication(target.initial);
    const storedKind = found?.kind;
    if (storedKind === undefined) {
      setKind(INTERVIEW_KINDS[0]!.value);
      setKindName("");
    } else if (INTERVIEW_KINDS.some((item) => item.value === storedKind)) {
      setKind(storedKind);
      setKindName("");
    } else {
      setKind(OTHER_KIND);
      setKindName(storedKind);
    }
    setAt(found ? dateTimeValue(found.scheduled_at) : "");
    setNotes(found?.notes ?? "");
    setMessage(null);
    setRemoving(false);
    guard.release();
    // Reset when the form opens, or opens on another interview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editing?.interviewId]);

  async function save() {
    if (guard.busy.current) return;
    if (!at) {
      setMessage("Pick a date and time.");
      return;
    }
    const body = { kind: kind === OTHER_KIND ? kindName.trim() || "other" : kind, scheduledAt: at, notes };
    await attempt(
      guard,
      setMessage,
      "Could not save that interview.",
      () =>
        (found ? send(`/api/interviews/${found.id}`, "PUT", body) : send(`/api/applications/${application}/interviews`, "POST", body)).then(() => undefined),
      () => {
        onClose();
        onSaved();
      },
    );
  }

  async function remove() {
    if (!found || guard.busy.current) return;
    setRemoving(false);
    await attempt(guard, setMessage, "Could not remove that interview.", () => send(`/api/interviews/${found.id}`, "DELETE").then(() => undefined), () => {
      onClose();
      onSaved();
    });
  }

  const kindOptions = [...INTERVIEW_KINDS.map((item) => ({ value: item.value, label: item.label })), { value: OTHER_KIND, label: "Other" }];
  const organization = target.fixed?.organization;

  return (
    <FormDialog
      title={found ? "Edit interview" : "New interview"}
      label="Interview"
      isOpen={isOpen}
      onClose={onClose}
      saving={guard.saving}
      canSave={!target.noApplications}
      removeTitle={found ? (organization ? `Remove the interview with ${organization}?` : "Remove this interview?") : undefined}
      removing={removing}
      onRemoving={setRemoving}
      onRemove={() => void remove()}
      onSave={() => void save()}
    >
      {target.noApplications ? (
        <NoApplications onOpenOpportunities={onOpenOpportunities} />
      ) : (
        <VStack gap={3}>
          <FormError message={message} />
          <ApplicationField fixed={target.fixed} choices={target.choices} value={application} onChange={(next) => {
            onPicked?.();
            setApplication(next);
          }} />
          <Selector label="Kind" value={kind} onChange={(next) => {
            onPicked?.();
            setKind(next);
          }} options={kindOptions} />
          {kind === OTHER_KIND ? <TextInput label="Kind name" value={kindName} onChange={setKindName} /> : null}
          <div className="sched-field">
            <label htmlFor="interview-at">Date and time</label>
            <input id="interview-at" type="datetime-local" required value={at} onChange={(event) => setAt(event.target.value)} />
          </div>
          <TextInput label="Notes" value={notes} onChange={setNotes} />
        </VStack>
      )}
    </FormDialog>
  );
}

/** Adds an offer decision, or changes one. The same fields do both. */
export function OfferForm({
  feed,
  editing,
  applicationId,
  isOpen,
  onClose,
  onSaved,
  onSaving,
  onPicked,
  onOpenOpportunities,
}: {
  feed: ScheduleFeed;
  editing: { offerId: string } | null;
  applicationId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** When a save or removal starts and when it lands. */
  onSaving?: (saving: boolean) => void;
  /** When a pick is made in one of its choosers, which fires no input event of its own. */
  onPicked?: () => void;
  onOpenOpportunities: () => void;
}) {
  const found = editing ? (feed.offers.find((item) => item.id === editing.offerId) ?? null) : null;
  const target = useApplicationTarget(feed, found?.application_id ?? null, applicationId);

  const [application, setApplication] = useState("");
  const [summary, setSummary] = useState("");
  const [decideBy, setDecideBy] = useState("");
  const [keptDecide, setKeptDecide] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const guard = useSaveGuard(onSaving);

  useEffect(() => {
    if (!isOpen) return;
    setApplication(target.initial);
    setSummary(found?.summary ?? "");
    setDecideBy(readScheduleDate(found?.decision_due_at)?.day ?? "");
    setKeptDecide(unreadableDate(found?.decision_due_at));
    setMessage(null);
    setRemoving(false);
    guard.release();
    // Reset when the form opens, or opens on another offer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editing?.offerId]);

  async function save() {
    if (guard.busy.current) return;
    if (!summary.trim()) {
      setMessage("Write a short summary of the offer.");
      return;
    }
    const body = { summary: summary.trim(), decisionDueAt: decideBy || keptDecide };
    await attempt(
      guard,
      setMessage,
      "Could not save that offer.",
      () => (found ? send(`/api/offers/${found.id}`, "PUT", body) : send(`/api/applications/${application}/offers`, "POST", body)).then(() => undefined),
      () => {
        onClose();
        onSaved();
      },
    );
  }

  async function remove() {
    if (!found || guard.busy.current) return;
    setRemoving(false);
    await attempt(guard, setMessage, "Could not remove that offer.", () => send(`/api/offers/${found.id}`, "DELETE").then(() => undefined), () => {
      onClose();
      onSaved();
    });
  }

  const organization = target.fixed?.organization;

  return (
    <FormDialog
      title={found ? "Edit offer decision" : "New offer decision"}
      label="Offer decision"
      isOpen={isOpen}
      onClose={onClose}
      saving={guard.saving}
      canSave={!target.noApplications}
      removeTitle={found ? (organization ? `Remove the offer decision from ${organization}?` : "Remove this offer decision?") : undefined}
      removing={removing}
      onRemoving={setRemoving}
      onRemove={() => void remove()}
      onSave={() => void save()}
    >
      {target.noApplications ? (
        <NoApplications onOpenOpportunities={onOpenOpportunities} />
      ) : (
        <VStack gap={3}>
          <FormError message={message} />
          <ApplicationField fixed={target.fixed} choices={target.choices} value={application} onChange={(next) => {
            onPicked?.();
            setApplication(next);
          }} />
          <TextInput label="Summary" isRequired value={summary} onChange={setSummary} />
          <div className="sched-field">
            <label htmlFor="offer-decide-by">Decide by</label>
            <input
              id="offer-decide-by"
              type="date"
              value={decideBy}
              aria-describedby={keptDecide ? "offer-decide-note offer-decide-kept" : "offer-decide-note"}
              onChange={(event) => {
                setDecideBy(event.target.value);
                if (event.target.value) setKeptDecide("");
              }}
            />
            <small id="offer-decide-note">An offer without a decide-by date won't appear on the schedule.</small>
            {keptDecide ? <KeptDate id="offer-decide-kept" value={keptDecide} onClear={() => setKeptDecide("")} /> : null}
          </div>
        </VStack>
      )}
    </FormDialog>
  );
}
