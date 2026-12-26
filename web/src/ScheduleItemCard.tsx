import { useEffect, useRef, useState } from "react";
import { CalendarClock, Briefcase, NotebookText, Pencil, Repeat, Trash2, Wallet, X } from "lucide-react";
import { clock, clockRange } from "@core/clock";
import { endsOpenRepeat, hasLaterInSeries, type ScheduleFeed, type ScheduleItem, type ScheduleKind } from "@core/home-schedule";
import { payScheduleKindText } from "@core/pay-schedule";
import { dayText, rangeText } from "@core/schedule-month";
import { paydayText, periodDaysText } from "./PayScheduleBox";
import { PaydayPanel } from "./PaydayChange";
import { FloatingCard } from "./FloatingCard";
import { FormError, RemoveConfirm, send } from "./ScheduleForms";
import { useTimeFormat } from "./time-format";

const KIND_NAMES: Record<ScheduleKind, string> = {
  event: "Event",
  shift: "Shift",
  pay: "Payday",
  task: "Task",
  interview: "Interview",
  offer: "Offer decision",
};

/** What the card says about when: a line, and a quieter line under it. */
function whenOf(item: ScheduleItem, feed: ScheduleFeed, format: ReturnType<typeof useTimeFormat>): [string, string] {
  if (item.kind === "event") {
    const ev = feed.events?.find((e) => e.id === item.id);
    const first = item.span?.first ?? item.day;
    const last = item.span?.last ?? item.day;
    const times = ev?.start && ev.end ? clockRange(ev.start, ev.end, format) : null;
    const count = item.span?.count ?? 1;
    if (count > 1) return [rangeText(first, last), `${count} days, ${times ?? "all day"}`];
    return [rangeText(first, last), times ?? "All day"];
  }
  if (item.kind === "shift") {
    const overnight = item.until !== null && item.time !== null && item.until < item.time;
    return [dayText(item.day), `${clockRange(item.time ?? "", item.until ?? "", format)}${overnight ? ", ends the next day" : ""}`];
  }
  if (item.kind === "pay") return [paydayText(item.day), item.period ? `Pays for ${periodDaysText(item.period)}` : ""];
  if (item.kind === "task") return [item.day ? `Due ${dayText(item.day)}` : "No due date", item.done ? "Done" : ""];
  if (item.kind === "offer") return [item.day ? `Decide by ${dayText(item.day)}` : "No decide-by date", ""];
  return [dayText(item.day), item.time ? clock(item.time, format) : ""];
}

/**
 * An item on Schedule, opened to read: what it is, when, its job and notes.
 * Edit opens its form; interviews and offer decisions are changed on their application.
 */
export function ScheduleItemCard({
  item,
  anchor,
  feed,
  onClose,
  onEdit,
  onOpenApplication,
  onRemoved,
  onPayChanged,
  onSaving,
  applicationShown = true,
}: {
  item: ScheduleItem;
  anchor: HTMLElement;
  feed: ScheduleFeed;
  onClose: (refocus: boolean) => void;
  onEdit: () => void;
  onOpenApplication: () => void;
  onRemoved: () => void;
  /** A payday was changed: load Schedule again. */
  onPayChanged?: () => void;
  /** When a removal starts and when it lands; and while a payday is being changed, so Home keeps its layout for the form. */
  onSaving?: (saving: boolean) => void;
  /** Off while Opportunities is left out of the app: interviews and offers are changed here instead. */
  applicationShown?: boolean;
}) {
  const format = useTimeFormat();
  const [removing, setRemoving] = useState(false);
  const [changingPay, setChangingPay] = useState(false);
  const reportSaving = useRef(onSaving);
  reportSaving.current = onSaving;
  useEffect(() => {
    if (!changingPay) return;
    reportSaving.current?.(true);
    return () => reportSaving.current?.(false);
  }, [changingPay]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const fromApplication = (item.kind === "interview" || item.kind === "offer") && applicationShown;
  // An interview or offer changed here removes itself from its own form.
  const editOnly = (item.kind === "interview" || item.kind === "offer") && !applicationShown;
  // A payday comes from its pay schedule; what happened on it is changed here, below.
  const payday = item.kind === "pay";
  const paySchedule = payday ? feed.pay?.schedules.find((s) => item.id.startsWith(`pay:${s.id}:`)) : undefined;
  const paidJobs = payday ? (feed.pay?.jobs ?? []).filter((j) => item.jobs?.includes(j.id)) : [];
  const [when, sub] = whenOf(item, feed, format);

  const ev = item.kind === "event" ? feed.events?.find((e) => e.id === item.id) : undefined;
  const shift = item.kind === "shift" ? feed.shifts?.find((s) => s.id === item.id) : undefined;
  const interview = item.kind === "interview" ? feed.interviews.find((i) => i.id === item.id) : undefined;
  const job =
    item.kind === "event"
      ? ev?.role_id
        ? [ev.role_title, ev.organization].filter(Boolean).join(" · ")
        : ""
      : item.kind === "task"
        ? item.detail.replace(/^Task · /, "Plan · ")
        : payday
          ? ""
          : item.detail;
  const notes = (ev?.note ?? shift?.note ?? interview?.notes ?? "").trim();
  const repeats = shift ? shift.series_size > 1 || shift.repeat_open === true : false;
  const later = shift ? hasLaterInSeries(feed.shifts ?? [], shift.id) : false;
  // The only shift left of a repeat that never ends takes the repeat with it, so it says so.
  const endsRepeat = shift ? endsOpenRepeat(feed.shifts ?? [], shift.id) : false;

  async function remove(scope: "one" | "following" = "one") {
    if (busy) return;
    setRemoving(false);
    setBusy(true);
    onSaving?.(true);
    const url =
      item.kind === "event"
        ? `/api/schedule-events/${item.id}`
        : item.kind === "task"
          ? `/api/tasks/${item.id}`
          : `/api/shifts/${item.id}${scope === "following" ? "?scope=following" : ""}`;
    try {
      await send(url, "DELETE");
      onRemoved();
    } catch {
      setMessage(`Could not remove that ${KIND_NAMES[item.kind].toLowerCase()}.`);
      setBusy(false);
    } finally {
      onSaving?.(false);
    }
  }

  const removeTitle =
    item.kind === "shift"
      ? `Remove the shift "${item.title}" on ${dayText(item.day)}${endsRepeat ? " and end its weekly repeat" : ""}?`
      : `Remove the ${KIND_NAMES[item.kind].toLowerCase()} "${item.title}"?`;

  return (
    <FloatingCard anchor={anchor} label={item.title} className={`sched-read is-${item.kind}`} width={340} holdOpen={removing || changingPay} onClose={onClose}>
      <div className="sched-read-tools">
        {fromApplication || payday ? null : (
          <>
            <button type="button" className="sched-read-edit" data-autofocus onClick={onEdit} disabled={busy}>
              <Pencil size={13} aria-hidden="true" />
              Edit
            </button>
            {editOnly ? null : (
              <button type="button" className="sched-read-icon is-delete" aria-label="Delete" title="Delete" onClick={() => setRemoving(true)} disabled={busy}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}
          </>
        )}
        <button type="button" className="sched-read-icon" aria-label="Close" title="Close (Esc)" onClick={() => onClose(true)}>
          <X size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="sched-read-title">
        <span className={`sched-mark is-${item.kind}`} aria-hidden="true" />
        <h3>{item.kind === "task" && item.done ? `✓ ${item.title}` : item.title}</h3>
      </div>
      <p className="sched-read-kind">{KIND_NAMES[item.kind]}</p>
      <FormError message={message} />
      <p className="sched-read-line">
        <CalendarClock size={14} aria-hidden="true" />
        <span>
          {when}
          {sub ? <span className="sched-read-sub">{sub}</span> : null}
        </span>
      </p>
      {job ? (
        <p className="sched-read-line">
          <Briefcase size={14} aria-hidden="true" />
          <span>{job}</span>
        </p>
      ) : null}
      {paidJobs.map((paid) => (
        <p key={paid.id} className="sched-read-line">
          <Briefcase size={14} aria-hidden="true" />
          <span>{[paid.title, paid.organization].filter(Boolean).join(" · ")}</span>
        </p>
      ))}
      {paySchedule ? (
        <p className="sched-read-line">
          <Wallet size={14} aria-hidden="true" />
          <span>{`${paySchedule.name}, ${payScheduleKindText(paySchedule).toLowerCase()}`}</span>
        </p>
      ) : null}
      {payday && item.payday && item.payday !== item.day ? <p className="sched-read-hint">{`Moved from ${paydayText(item.payday)}.`}</p> : null}
      {payday && paySchedule ? (
        <PaydayPanel
          schedule={paySchedule}
          payday={item.payday ?? item.day}
          jobs={paidJobs}
          changes={feed.pay?.changes ?? []}
          onChanged={() => onPayChanged?.()}
          onEditing={setChangingPay}
        />
      ) : null}
      {repeats ? (
        <p className="sched-read-line">
          <Repeat size={14} aria-hidden="true" />
          <span>Weekly</span>
        </p>
      ) : null}
      {notes ? (
        <p className="sched-read-line">
          <NotebookText size={14} aria-hidden="true" />
          <span className="sched-read-notes">{notes}</span>
        </p>
      ) : null}
      {fromApplication ? (
        <>
          <p className="sched-read-hint">Added and changed on its job application.</p>
          <div className="sched-read-foot">
            <button type="button" className="sched-read-primary" data-autofocus onClick={onOpenApplication}>
              Open Opportunities
            </button>
          </div>
        </>
      ) : null}
      <RemoveConfirm
        title={removeTitle}
        isOpen={removing}
        onClose={() => setRemoving(false)}
        onRemove={() => void remove("one")}
        choices={
          later
            ? [
                { label: "Just this shift", onChoose: () => void remove("one") },
                { label: "This and the later ones", onChoose: () => void remove("following") },
              ]
            : undefined
        }
      />
    </FloatingCard>
  );
}
