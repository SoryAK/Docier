import { useEffect, useId, useRef, useState } from "react";
import type { PayJob } from "@core/pay-jobs";
import { addDays, periodsBetween, type PaySchedule } from "@core/pay-schedule";
import {
  PAYDAY_OUTCOMES,
  PAYDAY_OUTCOME_LABEL,
  changesFor,
  changeSummary,
  moneyText,
  moveFor,
  shortDay,
  weekdayDay,
  type PaydayChange,
  type PaydayOutcome,
} from "@core/payday-changes";
import { removePaydayChange, savePaydayChange } from "./pay-schedules-store";
import "./pay-schedules.css";

type Range = "one" | "through" | "after";
type Fold = "note" | "range" | "amount";

type Draft = {
  outcome: PaydayOutcome | null;
  jobId: string;
  range: Range;
  through: string;
  paidOn: string;
  amount: string;
  rate: string;
  note: string;
  open: Fold[];
};

const ERRORS: Record<string, string> = {
  "paid-on-required": "Give the day.",
  "paid-on-invalid": "Pick a real day.",
  "paid-on-after-payday": "It came after the payday: pick a later day.",
  "moved-same-day": "Pick a day other than the payday.",
  "amount-required": "Give the amount that came.",
  "amount-invalid": "The amount should be a number above 0.",
  "rate-required": "Give the rate for these paydays.",
  "rate-invalid": "The rate should be a number above 0.",
  "through-invalid": "Pick a later payday to end on.",
  "note-too-long": "Keep it to 500 characters.",
  "job-required": "Pick the job it's for.",
  "pay-schedule-not-found": "That pay schedule was removed.",
  "job-not-found": "That job was removed.",
  "payday-not-found": "The schedule changed and this isn't a payday any more. Close it and open the payday again.",
};

const listNames = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/**
 * A payday, opened: what changed on it, with Edit and Remove, and "Change this
 * payday…", which grows the same card with "What happened?" as a row of chips
 * and only the picked answer's fields beneath (the approved round 2 mockup).
 * Status, amount, rate and why are for one job; a moved day is the schedule's.
 */
export function PaydayPanel({
  schedule,
  payday,
  jobs,
  scheduleJobs = jobs,
  changes,
  onChanged,
  onEditing,
}: {
  schedule: PaySchedule;
  /** The payday as the schedule makes it. */
  payday: string;
  /** The jobs it pays (on a job's page, just that job). */
  jobs: PayJob[];
  /** Every job the schedule pays on this payday, which a move moves; on a job's page, more than `jobs`. */
  scheduleJobs?: PayJob[];
  changes: PaydayChange[];
  onChanged: () => void;
  /** Whether the change form or a remove question is open, so the card around it stays open. */
  onEditing?: (editing: boolean) => void;
}) {
  const headId = useId();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<PaydayChange | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  // Counts each time the form opens or closes, so a save closes only the form it was started from.
  const opening = useRef(0);
  useEffect(() => onEditing?.(draft !== null || removing !== null), [draft, removing, onEditing]);

  // The keyboard follows the form: onto the answers when it opens, back to the payday when it closes.
  const formOpen = draft !== null;
  const wasOpen = useRef(false);
  useEffect(() => {
    const root = panel.current;
    if (formOpen && !wasOpen.current) (root?.querySelector<HTMLElement>(".payday-chip[aria-pressed='true']") ?? root?.querySelector<HTMLElement>(".payday-chip"))?.focus();
    if (!formOpen && wasOpen.current) root?.querySelector<HTMLElement>(".payday-btn")?.focus();
    wasOpen.current = formOpen;
  }, [formOpen]);

  // Every change covering this payday for each job: the one in effect first, then any a newer one covers.
  const jobChanges = jobs.map((job) => ({ job, covering: changesFor(changes, schedule.id, job.id, payday) }));
  const moved = moveFor(changes, schedule.id, payday);
  // A job can take a change of its own here unless one already starts on this payday (that one is edited instead).
  const free = jobChanges.filter((entry) => !entry.covering.some((change) => change.from === payday)).map((entry) => entry.job);
  const laterThan = (day: string) =>
    periodsBetween(schedule, addDays(day, 1), addDays(day, 400))
      .map((period) => period.payday)
      .filter((later) => later > day)
      .slice(0, 26);
  const later = laterThan(editing?.from ?? payday);

  function start(change: PaydayChange | null, outcome: PaydayOutcome | null = null) {
    opening.current += 1;
    setEditing(change);
    setError("");
    setRemoving(null);
    const from = change?.from ?? payday;
    const after = laterThan(from);
    setDraft({
      outcome: change?.outcome ?? outcome,
      jobId: change?.jobId ?? free[0]?.id ?? jobs[0]?.id ?? "",
      range: !change || change.through === change.from ? "one" : change.through === null ? "after" : "through",
      through: change?.through && change.through !== change.from ? change.through : (after[1] ?? after[0] ?? from),
      paidOn: change?.paidOn ?? "",
      amount: change?.amount != null ? String(change.amount) : "",
      rate: change?.rate != null ? String(change.rate) : "",
      note: change?.note ?? "",
      open: [
        ...(change?.note ? (["note"] as Fold[]) : []),
        ...(change && change.through !== change.from ? (["range"] as Fold[]) : []),
        ...(change?.amount != null ? (["amount"] as Fold[]) : []),
      ],
    });
  }

  const edit = (patch: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...patch } : current));
  const unfold = (fold: Fold) => setDraft((current) => (current && !current.open.includes(fold) ? { ...current, open: [...current.open, fold] } : current));

  async function save() {
    if (!draft?.outcome || busy) return;
    const from = editing?.from ?? payday;
    const outcome = draft.outcome;
    const ranged = outcome === "different-rate" || (outcome === "not-paid" && draft.open.includes("range"));
    const range: Range = ranged ? draft.range : "one";
    const defaultDay = outcome === "moved" ? addDays(from, -1) : addDays(from, 1);
    setBusy(true);
    setError("");
    const started = opening.current;
    const saved = await savePaydayChange(
      {
        scheduleId: schedule.id,
        jobId: outcome === "moved" ? null : draft.jobId,
        from,
        through: range === "one" ? from : range === "after" ? null : draft.through,
        outcome,
        paidOn: outcome === "paid-late" || outcome === "moved" ? draft.paidOn || defaultDay : null,
        amount: outcome === "different-amount" || (outcome === "paid-late" && draft.open.includes("amount")) ? draft.amount : null,
        rate: outcome === "different-rate" ? draft.rate : null,
        note: outcome === "not-paid" || outcome === "different-amount" || draft.open.includes("note") ? draft.note : "",
      },
      editing?.id,
    );
    setBusy(false);
    // Cancelled and opened again while it saved: the new form is left as it is; what was saved still shows.
    const same = started === opening.current;
    if (!saved.ok) {
      if (same) setError(ERRORS[saved.error] ?? "That change couldn't be saved. Try again.");
      return;
    }
    if (same) close();
    onChanged();
  }

  function close() {
    opening.current += 1;
    setDraft(null);
    setEditing(null);
    setError("");
  }

  async function remove(id: string) {
    setBusy(true);
    setError("");
    const ok = await removePaydayChange(id);
    setBusy(false);
    if (!ok) {
      setError("That change couldn't be removed. Try again.");
      return;
    }
    setRemoving(null);
    onChanged();
  }

  function changeBlock(change: PaydayChange, job: PayJob | null, covered = false) {
    const title = change.outcome === "moved" ? "Moved, for the schedule" : `Changed · ${PAYDAY_OUTCOME_LABEL[change.outcome].full}${job && jobs.length > 1 ? ` · ${job.title}` : ""}`;
    return (
      <div key={change.id} className="payday-changed">
        <div className="payday-changed-label">{title}</div>
        {changeSummary(change, schedule.name, job?.pay.currency || undefined).map((line) => (
          <p key={line}>{line}</p>
        ))}
        {change.note ? <p className="payday-why">{`Why: ${change.note}`}</p> : null}
        {covered ? <p className="payday-why">A newer change covers this payday.</p> : null}
        {removing === change.id ? (
          <div className="payday-confirm">
            <p>
              {change.outcome === "moved"
                ? `Remove this change? The payday goes back to ${weekdayDay(change.from)}.`
                : `Remove this change? The ${change.through === change.from ? "payday goes" : "paydays go"} back to how the schedule makes ${change.through === change.from ? "it" : "them"}.`}
            </p>
            <div className="payday-row">
              <button type="button" className="payday-btn is-danger" disabled={busy} onClick={() => void remove(change.id)}>
                Remove
              </button>
              <button type="button" className="payday-btn" onClick={() => setRemoving(null)}>
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <div className="payday-row">
            <button type="button" className="payday-btn" onClick={() => start(change)}>
              ✎ Edit
            </button>
            <button type="button" className="payday-link is-danger" onClick={() => setRemoving(change.id)}>
              Remove this change
            </button>
          </div>
        )}
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="payday-panel" ref={panel}>
        {jobChanges.flatMap(({ job, covering }) => covering.map((change, index) => changeBlock(change, job, index > 0)))}
        {moved ? changeBlock(moved, null) : null}
        {error ? (
          <p className="payday-error" role="alert">
            {error}
          </p>
        ) : null}
        {/* A new change needs a job with none starting here; one that starts here is changed with its own Edit. */}
        {free.length > 0 ? (
          <div className="payday-row">
            <button type="button" className="payday-btn is-primary" onClick={() => start(null)}>
              Change this payday…
            </button>
          </div>
        ) : !moved ? (
          // Every job's payday is changed already, but the schedule's payday can still move.
          <div className="payday-row">
            <button type="button" className="payday-btn is-primary" onClick={() => start(null, "moved")}>
              Move this payday…
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  const from = editing?.from ?? payday;
  const outcome = draft.outcome;
  // Answers for a job need a job free to take one; an edited change stays what it is: a job's, or the schedule's move.
  const forJobs = editing ? jobs.filter((job) => job.id === editing.jobId) : free;
  const choices = PAYDAY_OUTCOMES.filter((choice) =>
    editing ? (choice === "moved") === (editing.outcome === "moved") : choice === "moved" ? !moved : forJobs.length > 0,
  );
  const job = jobs.find((item) => item.id === draft.jobId);
  const why = (label = "Why", placeholder = "Payroll error, paid with the next check") => (
    <label className="payday-field">
      <span>
        {label} <span className="payday-hint">in your words</span>
      </span>
      <textarea value={draft.note} placeholder={placeholder} onChange={(event) => edit({ note: event.target.value })} />
    </label>
  );
  const fold = (name: Fold, label: string, body: React.ReactNode) =>
    draft.open.includes(name) ? (
      body
    ) : (
      <button type="button" className="payday-fold" onClick={() => unfold(name)}>
        {`＋ ${label}`}
      </button>
    );
  const range = (
    <fieldset className="payday-range">
      <legend>For how many paydays?</legend>
      <label>
        <input type="radio" name={`${headId}-range`} checked={draft.range === "one"} onChange={() => edit({ range: "one" })} /> Just this payday
      </label>
      <span className="payday-range-through">
        <label>
          <input type="radio" name={`${headId}-range`} checked={draft.range === "through"} onChange={() => edit({ range: "through" })} /> From this one through
        </label>
        <select aria-label="Last payday" value={draft.through} onChange={(event) => edit({ range: "through", through: event.target.value })}>
          {later.map((day) => (
            <option key={day} value={day}>
              {weekdayDay(day)}
            </option>
          ))}
        </select>
      </span>
      <label>
        <input type="radio" name={`${headId}-range`} checked={draft.range === "after"} onChange={() => edit({ range: "after" })} /> This one and every one after
      </label>
    </fieldset>
  );
  const usual = job && job.pay.payType === "hourly" && job.pay.amount ? job.pay.amount : null;

  let fields: React.ReactNode = null;
  if (outcome === "paid") fields = <>{<p className="payday-aside">{`Marks ${weekdayDay(from)} as paid. Nothing else to fill in.`}</p>}{fold("note", "Add a note", why("Note", "Anything worth remembering"))}</>;
  if (outcome === "not-paid") fields = <>{why()}{fold("range", "Not paid for more than this payday", range)}</>;
  if (outcome === "paid-late")
    fields = (
      <>
        <label className="payday-field">
          <span>The day it came</span>
          <input type="date" min={addDays(from, 1)} value={draft.paidOn || addDays(from, 1)} onChange={(event) => edit({ paidOn: event.target.value })} />
        </label>
        {fold(
          "amount",
          "Add the amount that came",
          <label className="payday-field">
            <span>Amount</span>
            <input type="text" inputMode="decimal" placeholder="0.00" value={draft.amount} onChange={(event) => edit({ amount: event.target.value })} />
          </label>,
        )}
        {fold("note", "Add why", why("Why", "Payroll ran a day behind"))}
      </>
    );
  if (outcome === "different-amount")
    fields = (
      <>
        <label className="payday-field">
          <span>Amount that came</span>
          <input type="text" inputMode="decimal" placeholder="0.00" value={draft.amount} onChange={(event) => edit({ amount: event.target.value })} />
        </label>
        {why("Why", "Short one shift, paid on the next check")}
      </>
    );
  if (outcome === "different-rate")
    fields = (
      <>
        <label className="payday-field">
          <span>Rate for these paydays</span>
          <span className="payday-money">
            <input type="text" inputMode="decimal" placeholder="0.00" value={draft.rate} onChange={(event) => edit({ rate: event.target.value })} />
            <span className="payday-hint">{usual ? `per hour · usual ${moneyText(usual, job?.pay.currency || undefined)}/hr` : "per hour"}</span>
          </span>
        </label>
        {range}
        <p className="payday-aside">
          {`This isn't a raise. The usual rate comes back ${draft.range === "after" ? "only if this change is removed" : draft.range === "one" ? "after this payday" : `after ${shortDay(draft.through)}`}.`}
        </p>
        {fold("note", "Add why", why("Why", "Holiday premium for the winter weeks"))}
      </>
    );
  if (outcome === "moved")
    fields = (
      <>
        <label className="payday-field">
          <span>The new day</span>
          <input type="date" value={draft.paidOn || addDays(from, -1)} onChange={(event) => edit({ paidOn: event.target.value })} />
        </label>
        <p className="payday-aside">{`One payday only. It moves ${weekdayDay(from)} for ${listNames(scheduleJobs.map((item) => item.title))}, which ${schedule.name} pays.`}</p>
        {fold("note", "Add why", why("Why", "Christmas Eve, payroll runs a day early"))}
      </>
    );

  return (
    <div
      ref={panel}
      className="payday-panel is-changing"
      onKeyDown={(event) => {
        // Escape lets the change go first; the card around it closes on the next one.
        if (event.key !== "Escape") return;
        event.preventDefault();
        close();
      }}
    >
      <div role="group" aria-labelledby={headId} className="payday-ask">
        <h4 id={headId}>{editing ? "Edit this change: what happened?" : "What happened?"}</h4>
        <div className="payday-chips">
          {choices.map((choice) => (
            <button
              key={choice}
              type="button"
              className="payday-chip"
              aria-pressed={outcome === choice}
              title={PAYDAY_OUTCOME_LABEL[choice].hint}
              onClick={() => {
                setError("");
                edit({ outcome: choice });
              }}
            >
              {PAYDAY_OUTCOME_LABEL[choice].short}
            </button>
          ))}
        </div>
      </div>
      {outcome ? (
        <div className="payday-fields">
          <p className="payday-lead">{PAYDAY_OUTCOME_LABEL[outcome].hint}</p>
          {outcome !== "moved" && !editing && forJobs.length > 1 ? (
            <label className="payday-field">
              <span>For</span>
              <select value={draft.jobId} onChange={(event) => edit({ jobId: event.target.value })}>
                {forJobs.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {fields}
        </div>
      ) : (
        <p className="payday-lead">Pick one. Only what it needs shows here.</p>
      )}
      {error ? (
        <p className="payday-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="payday-row is-end">
        <button
          type="button"
          className="payday-btn"
          onClick={close}
        >
          Cancel
        </button>
        {outcome ? (
          <button type="button" className="payday-btn is-primary" disabled={busy} onClick={() => void save()}>
            Save
          </button>
        ) : null}
      </div>
    </div>
  );
}
