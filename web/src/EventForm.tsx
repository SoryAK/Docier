import { useEffect, useState, type ReactNode } from "react";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { ScheduleFeed } from "@core/home-schedule";
import { EVENT_NOTE_MAX, EVENT_TITLE_MAX, eventDays } from "@core/schedule-events";
import { rangeText } from "@core/schedule-month";
import { attempt, FormDialog, FormError, RequestError, send, useSaveGuard } from "./ScheduleForms";
import type { ShiftRole } from "./ShiftForm";

const NO_JOB = "__no-job__";

const MESSAGES: Record<string, string> = {
  "event-title-missing": "Give the event a title.",
  "event-title-long": `Keep the title to ${EVENT_TITLE_MAX.toLocaleString("en-US")} characters.`,
  "event-note-long": `Keep the notes to ${EVENT_NOTE_MAX.toLocaleString("en-US")} characters.`,
  "event-day-invalid": "Pick the first and last days.",
  "event-order-invalid": "An event runs for a year at most.",
  "event-time-invalid": "Pick a start and an end. On one day, the end comes after the start.",
  "event-job-missing": "That job is no longer in your career history.",
  "not-found": "That event is no longer on Schedule.",
};

/** Near the limit, how much of it is used: "180 of 200 characters". */
function limitNote(value: string, max: number): string | undefined {
  return value.length >= max * 0.75 ? `${value.length.toLocaleString("en-US")} of ${max.toLocaleString("en-US")} characters` : undefined;
}

function jobLabel(title: string | null | undefined, organization: string | null | undefined): string {
  return [title?.trim(), organization?.trim()].filter(Boolean).join(" · ") || "Job";
}

/** Adds an event, or changes one: a day or a run of days, all day or timed, maybe on a job. The same fields do both. */
export function EventForm({
  feed,
  roles,
  editing,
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
  roles: ShiftRole[];
  editing: { eventId: string } | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** When a save or removal starts and when it lands. */
  onSaving?: (saving: boolean) => void;
  /** When a pick is made in one of its choosers, which fires no input event of its own. */
  onPicked?: () => void;
  /** Event · Shift · Task, shown only when adding. */
  kinds?: ReactNode;
  /** What a new event starts with: the title typed under another kind, and the picked day. */
  seed?: { title?: string; day?: string };
  onTitle?: (title: string) => void;
}) {
  const found = editing ? (feed.events?.find((item) => item.id === editing.eventId) ?? null) : null;
  const jobChoices = [
    { value: NO_JOB, label: "No job" },
    ...roles.filter((role) => role.current || role.id === found?.role_id).map((role) => ({ value: role.id, label: jobLabel(role.title, role.organization) })),
  ];
  if (found?.role_id && !jobChoices.some((choice) => choice.value === found.role_id)) {
    jobChoices.push({ value: found.role_id, label: jobLabel(found.role_title, found.organization) });
  }

  const [title, setTitle] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [allDay, setAllDay] = useState(true);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [job, setJob] = useState(NO_JOB);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const guard = useSaveGuard(onSaving);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(found ? found.title : (seed?.title ?? ""));
    setFirst(found ? found.first : (seed?.day ?? ""));
    setLast(found ? found.last : (seed?.day ?? ""));
    setAllDay(found ? found.start === null : true);
    setStart(found?.start ?? "");
    setEnd(found?.end ?? "");
    setJob(found?.role_id ?? NO_JOB);
    setNote(found?.note ?? "");
    setMessage(null);
    setRemoving(false);
    guard.release();
    // Reset when the form opens, or opens on another event.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editing?.eventId]);

  const days = first && last && last >= first ? eventDays(first, last) : 0;

  async function save() {
    if (guard.busy.current) return;
    if (!title.trim()) return setMessage(MESSAGES["event-title-missing"]!);
    if (title.trim().replace(/\s+/g, " ").length > EVENT_TITLE_MAX) return setMessage(MESSAGES["event-title-long"]!);
    if (note.trim().length > EVENT_NOTE_MAX) return setMessage(MESSAGES["event-note-long"]!);
    if (!first || !last) return setMessage(MESSAGES["event-day-invalid"]!);
    if (last < first) return setMessage("The last day comes before the first.");
    const body = { title: title.trim(), first, last, allDay, start: allDay ? null : start, end: allDay ? null : end, roleId: job === NO_JOB ? null : job, note };
    await attempt(
      guard,
      setMessage,
      (error) => (error instanceof RequestError && error.code ? (MESSAGES[error.code] ?? "Could not save that event.") : "Could not save that event."),
      () => send(found ? `/api/schedule-events/${found.id}` : "/api/schedule-events", found ? "PUT" : "POST", body).then(() => undefined),
      () => {
        onClose();
        onSaved();
      },
    );
  }

  async function remove() {
    if (!found || guard.busy.current) return;
    setRemoving(false);
    await attempt(guard, setMessage, "Could not remove that event.", () => send(`/api/schedule-events/${found.id}`, "DELETE").then(() => undefined), () => {
      onClose();
      onSaved();
    });
  }

  return (
    <FormDialog
      title={found ? "Edit event" : "New event"}
      label="Event"
      isOpen={isOpen}
      onClose={onClose}
      saving={guard.saving}
      removeTitle={found ? `Remove the event "${found.title}"?` : undefined}
      removing={removing}
      onRemoving={setRemoving}
      onRemove={() => void remove()}
      onSave={() => void save()}
      width={560}
      kinds={found ? undefined : kinds}
    >
      <VStack gap={3}>
        <FormError message={message} />
        <TextInput
          label="Title"
          isRequired
          value={title}
          description={limitNote(title, EVENT_TITLE_MAX)}
          onChange={(next) => {
            setTitle(next);
            onTitle?.(next);
          }}
        />
        <div className="sched-form-row">
          <div className="sched-field">
            <label htmlFor="event-first">From</label>
            <input
              id="event-first"
              type="date"
              required
              value={first}
              onChange={(event) => {
                const next = event.target.value;
                // A one-day event moves with its day; a range keeps its last day unless it would end first.
                if (!last || last === first || (next && last < next)) setLast(next);
                setFirst(next);
              }}
            />
          </div>
          <div className="sched-field">
            <label htmlFor="event-last">To</label>
            <input id="event-last" type="date" required value={last} aria-describedby="event-days" onChange={(event) => setLast(event.target.value)} />
          </div>
        </div>
        <small id="event-days" className="sched-days-note">
          {days > 1 ? `${days} days · ${rangeText(first, last)}` : ""}
        </small>
        <CheckboxInput label="All day" value={allDay} onChange={setAllDay} />
        {allDay ? null : (
          <div className="sched-form-row">
            <div className="sched-field">
              <label htmlFor="event-start">Starts</label>
              <input id="event-start" type="time" required value={start} onChange={(event) => setStart(event.target.value)} />
            </div>
            <div className="sched-field">
              <label htmlFor="event-end">Ends</label>
              <input id="event-end" type="time" required value={end} onChange={(event) => setEnd(event.target.value)} />
            </div>
          </div>
        )}
        {jobChoices.length > 1 ? <Selector label="Job" value={job} onChange={(next) => {
          onPicked?.();
          setJob(next);
        }} options={jobChoices} /> : null}
        <TextInput label="Notes" value={note} onChange={setNote} description={limitNote(note, EVENT_NOTE_MAX)} />
      </VStack>
    </FormDialog>
  );
}
