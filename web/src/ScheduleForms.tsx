import { useEffect, useId, useRef, useState, type ReactNode } from "react";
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

/** The guard every schedule form shares: one save or removal at a time. It stays held after a success, until the form opens again. */
function useSaveGuard() {
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  return {
    saving,
    busy,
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

/** The dialog every schedule form sits in: header, Remove (when changing), Cancel and Save. */
function FormDialog({
  title,
  label,
  isOpen,
  onClose,
  saving,
  canSave = true,
  closeLabel = "Cancel",
  removeTitle,
  removeChoices,
  removing,
  onRemoving,
  onRemove,
  onSave,
  children,
}: {
  title: string;
  label: string;
  isOpen: boolean;
  onClose: () => void;
  saving: boolean;
  canSave?: boolean;
  closeLabel?: string;
  /** Set when changing a stored record: the question Remove asks. */
  removeTitle?: string;
  /** Set when Remove offers more than one way to remove. */
  removeChoices?: RemoveChoice[];
  removing: boolean;
  onRemoving: (next: boolean) => void;
  onRemove: () => void;
  onSave: () => void;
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
        width={440}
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
          content={<LayoutContent label={label}>{children}</LayoutContent>}
          footer={
            <LayoutFooter>
              <HStack gap={2} vAlign="center">
                {removeTitle !== undefined ? <Button label="Remove" variant="secondary" isDisabled={saving} onClick={() => onRemoving(true)} /> : null}
                <Button label={closeLabel} variant="secondary" isDisabled={saving} onClick={onClose} />
                {canSave ? <Button label="Save" variant="primary" isDisabled={saving} onClick={onSave} /> : null}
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
async function attempt(
  guard: ReturnType<typeof useSaveGuard>,
  fail: (text: string) => void,
  failure: string | ((error: unknown) => string),
  run: () => Promise<void>,
  done: () => void,
) {
  guard.start();
  try {
    await run();
  } catch (error) {
    fail(typeof failure === "string" ? failure : failure(error));
    guard.release();
    return;
  }
  done();
}

type TaskRecord = ScheduleFeed["plans"][number]["tasks"][number];

function findTask(feed: ScheduleFeed, taskId: string): { plan: ScheduleFeed["plans"][number]; task: TaskRecord } | null {
  for (const plan of feed.plans) {
    const task = plan.tasks.find((item) => item.id === taskId);
    if (task) return { plan, task };
  }
  return null;
}

async function send(url: string, method: string, body?: unknown): Promise<Response> {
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
class RequestError extends Error {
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
}: {
  feed: ScheduleFeed;
  editing: { taskId: string } | null;
  planId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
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
  const guard = useSaveGuard();
  // A plan made by an earlier Save that did not finish. A retry adds to it.
  const [createdPlan, setCreatedPlan] = useState<{ id: string; title: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(found?.task.title ?? "");
    setDueOn(readScheduleDate(found?.task.due_on)?.day ?? "");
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
    >
      <VStack gap={3}>
        <FormError message={message} />
        <TextInput label="Title" isRequired value={title} onChange={setTitle} />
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
        {fixedPlan || createdPlan ? (
          <dl className="sched-fixed">
            <dt>Plan</dt>
            <dd>{fixedPlan?.title ?? createdPlan?.title}</dd>
          </dl>
        ) : (
          <>
            <Selector label="Plan" value={plan} onChange={setPlan} options={planOptions} />
            {plan === NEW_PLAN ? <TextInput label="Plan title" value={planTitle} onChange={setPlanTitle} /> : null}
          </>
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
  onOpenOpportunities,
}: {
  feed: ScheduleFeed;
  editing: { interviewId: string } | null;
  applicationId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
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
  const guard = useSaveGuard();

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
          <ApplicationField fixed={target.fixed} choices={target.choices} value={application} onChange={setApplication} />
          <Selector label="Kind" value={kind} onChange={setKind} options={kindOptions} />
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
  onOpenOpportunities,
}: {
  feed: ScheduleFeed;
  editing: { offerId: string } | null;
  applicationId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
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
  const guard = useSaveGuard();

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
          <ApplicationField fixed={target.fixed} choices={target.choices} value={application} onChange={setApplication} />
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

/** A current role a shift can belong to, with its named shifts. */
export type ShiftRole = {
  id: string;
  title: string;
  organization: string;
  current: boolean;
  namedShifts: Array<{ id: string; name: string; start: string; end: string }>;
};

const CUSTOM_TIMES = "__custom__";
const SHIFT_ERRORS: Record<string, string> = {
  "shift-day-invalid": "Choose a date.",
  "shift-time-invalid": "Choose a start and an end time that differ.",
  "shift-repeat-invalid": "Repeat up to a year after the first shift.",
};
const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shiftError(failure: string) {
  return (error: unknown) => (error instanceof RequestError && error.code ? SHIFT_ERRORS[error.code] : undefined) ?? failure;
}

/** "Tue 22 Dec", read from the day itself, with no time zone in between. */
function shiftDayName(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  return `${SHORT_WEEKDAYS[date.getDay()]} ${date.getDate()} ${SHORT_MONTHS[date.getMonth()]}`;
}

function roleLabel(title: string, organization: string): string {
  return organization ? `${title} · ${organization}` : title;
}

/** Adds a shift, or changes one. The same fields do both; a weekly repeat only when adding. */
export function ShiftForm({
  feed,
  roles,
  editing,
  isOpen,
  onClose,
  onSaved,
  onSetUpShifts,
}: {
  feed: ScheduleFeed;
  roles: ShiftRole[];
  editing: { shiftId: string } | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** Opens a role's named shifts in its settings. Without it, the form doesn't offer to. */
  onSetUpShifts?: (roleId: string) => void;
}) {
  const found = editing ? (feed.shifts?.find((item) => item.id === editing.shiftId) ?? null) : null;
  const current = roles.filter((role) => role.current);
  const roleChoices = current.map((role) => ({ value: role.id, label: roleLabel(role.title, role.organization) }));
  if (found && !roleChoices.some((choice) => choice.value === found.role_id)) {
    const stored = roles.find((role) => role.id === found.role_id);
    roleChoices.push({ value: found.role_id, label: roleLabel(stored?.title ?? found.role_title, stored?.organization ?? found.organization) });
  }
  const noRoles = !found && current.length === 0;

  const [role, setRole] = useState("");
  const [named, setNamed] = useState(CUSTOM_TIMES);
  const [name, setName] = useState("");
  const [day, setDay] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [repeatUntil, setRepeatUntil] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const guard = useSaveGuard();

  const namedShifts = roles.find((item) => item.id === role)?.namedShifts ?? [];

  useEffect(() => {
    if (!isOpen) return;
    const roleId = found?.role_id ?? (current.length === 1 ? current[0]!.id : "");
    const match = found
      ? roles
          .find((item) => item.id === found.role_id)
          ?.namedShifts.find((item) => item.name === found.name && item.start === found.start && item.end === found.end)
      : undefined;
    setRole(roleId);
    setNamed(match?.id ?? CUSTOM_TIMES);
    setName(found?.name ?? "");
    setDay(found?.day ?? "");
    setStart(found?.start ?? "");
    setEnd(found?.end ?? "");
    setNote(found?.note ?? "");
    setRepeatUntil("");
    setMessage(null);
    setRemoving(false);
    guard.release();
    // Reset when the form opens, or opens on another shift.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editing?.shiftId]);

  function pickRole(next: string) {
    setRole(next);
    setNamed(CUSTOM_TIMES);
  }

  function pickShift(next: string) {
    setNamed(next);
    const picked = namedShifts.find((item) => item.id === next);
    if (!picked) return;
    setStart(picked.start);
    setEnd(picked.end);
    setName(picked.name);
  }

  async function save() {
    if (guard.busy.current) return;
    if (!role) {
      setMessage("Choose a role.");
      return;
    }
    const body = { day, start, end, name: name.trim(), note };
    await attempt(
      guard,
      setMessage,
      shiftError("Could not save that shift."),
      () =>
        (found
          ? send(`/api/shifts/${found.id}`, "PUT", { roleId: role, ...body })
          : send(`/api/roles/${role}/shifts`, "POST", repeatUntil ? { ...body, repeatUntil } : body)
        ).then(() => undefined),
      () => {
        onClose();
        onSaved();
      },
    );
  }

  async function remove(scope: "one" | "following") {
    if (!found || guard.busy.current) return;
    setRemoving(false);
    await attempt(guard, setMessage, "Could not remove that shift.", () => send(`/api/shifts/${found.id}?scope=${scope}`, "DELETE").then(() => undefined), () => {
      onClose();
      onSaved();
    });
  }

  const inSeries = found !== null && found.series_size > 1;
  // "The later ones" only when there are some: the last shift of a repeat has none.
  const hasLater = found !== null && hasLaterInSeries(feed.shifts ?? [], found.id);
  const removeTitle = !found
    ? undefined
    : inSeries
      ? `Remove ${found.name ? `the ${found.name} shift` : "the shift"} on ${shiftDayName(found.day)}?`
      : "Remove this shift?";
  const repeat = !found && repeatUntil && day ? prepareRepeat(day, repeatUntil) : null;
  const adds = repeat?.ok ? repeat.days.length : 0;
  const overnight = Boolean(start && end) && isOvernight(start, end);
  // Overlaps are a warning only: the shift still saves.
  const overlaps =
    noRoles || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !start || !end || start === end
      ? []
      : clashesFor(scheduleItems(feed), { days: repeat?.ok ? repeat.days : [day], start, end }, found?.id);
  const shiftOptions = [
    ...namedShifts.map((item) => ({ value: item.id, label: `${item.name} · ${shiftTimes(item.start, item.end)}` })),
    { value: CUSTOM_TIMES, label: "Custom times" },
  ];

  return (
    <FormDialog
      title={found ? "Change shift" : "New shift"}
      label="Shift"
      isOpen={isOpen}
      onClose={onClose}
      saving={guard.saving}
      canSave={!noRoles}
      closeLabel={noRoles ? "Close" : "Cancel"}
      removeTitle={removeTitle}
      removeChoices={
        hasLater
          ? [
              { label: "Just this shift", onChoose: () => void remove("one") },
              { label: "This and the later ones", onChoose: () => void remove("following") },
            ]
          : undefined
      }
      removing={removing}
      onRemoving={setRemoving}
      onRemove={() => void remove("one")}
      onSave={() => void save()}
    >
      {noRoles ? (
        <p>Shifts belong to a role you're in now. Mark a role as current to add shifts.</p>
      ) : (
        <VStack gap={3}>
          <FormError message={message} />
          <Selector label="Role" placeholder="Choose a role" value={role} onChange={pickRole} options={roleChoices} />
          <Selector label="Shift" value={named} onChange={pickShift} options={shiftOptions} />
          {role && namedShifts.length === 0 && onSetUpShifts ? (
            <p className="sched-note">
              This role has no named shifts yet.{" "}
              <button
                type="button"
                className="sched-link"
                onClick={() => {
                  onClose();
                  onSetUpShifts(role);
                }}
              >
                Set up shifts for this role
              </button>
            </p>
          ) : null}
          {named === CUSTOM_TIMES ? <TextInput label="Name" value={name} onChange={setName} /> : null}
          <div className="sched-field">
            <label htmlFor="shift-day">Date</label>
            <input id="shift-day" type="date" required value={day} onChange={(event) => setDay(event.target.value)} />
          </div>
          <div className="sched-field">
            <label htmlFor="shift-start">Start</label>
            <input id="shift-start" type="time" required value={start} onChange={(event) => setStart(event.target.value)} />
          </div>
          <div className="sched-field">
            <label htmlFor="shift-end">End</label>
            <input id="shift-end" type="time" required value={end} aria-describedby={overnight ? "shift-end-note" : undefined} onChange={(event) => setEnd(event.target.value)} />
            {overnight ? <small id="shift-end-note">Ends the next day</small> : null}
          </div>
          <TextInput label="Note" value={note} onChange={setNote} />
          {found ? null : (
            <div className="sched-field">
              <label htmlFor="shift-repeat">Repeat weekly until</label>
              <input id="shift-repeat" type="date" value={repeatUntil} aria-describedby={adds > 0 ? "shift-repeat-note" : undefined} onChange={(event) => setRepeatUntil(event.target.value)} />
              {adds > 0 ? <small id="shift-repeat-note">{`Adds ${adds} ${adds === 1 ? "shift" : "shifts"}`}</small> : null}
            </div>
          )}
          {overlaps.length > 0 ? (
            <ul className="sched-clash-warn">
              {overlaps.slice(0, 3).map((clash) => (
                <li key={`${clash.with.id}-${clash.from}`}>{`Overlaps ${clash.with.title} · ${clash.with.detail} on ${shiftDayName(clash.with.day)}, ${clash.from}–${clash.to}`}</li>
              ))}
              {overlaps.length > 3 ? <li>{`and ${overlaps.length - 3} more`}</li> : null}
            </ul>
          ) : null}
        </VStack>
      )}
    </FormDialog>
  );
}
