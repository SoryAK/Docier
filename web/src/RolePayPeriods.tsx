import { useEffect, useMemo, useRef, useState } from "react";
import { clockRange } from "@core/clock";
import { itemsForJob, paydayWindow, scheduleItems, type ScheduleFeed, type ScheduleItem } from "@core/home-schedule";
import { jobPaydaysFrom, jobPeriod } from "@core/pay-jobs";
import { payScheduleSummary } from "@core/pay-schedule";
import { changeFor, moveFor, paydayMark } from "@core/payday-changes";
import { rangeText } from "@core/schedule-month";
import type { WorkMapRole } from "@core/work-map";
import { paydayText, periodDaysText, today } from "./PayScheduleBox";
import { PaydayPanel } from "./PaydayChange";
import { usePaySchedules } from "./pay-schedules-store";
import type { RoleSettingsPanel } from "./RoleSettings";
import { useTimeFormat } from "./time-format";
import { ShiftForm, type ShiftRole } from "./ShiftForm";

type ShiftData = { shifts: NonNullable<ScheduleFeed["shifts"]>; roles: ShiftRole[] };

/**
 * The shifts and the jobs they can be on, loaded again when `role` or `loads` changes. A failed load keeps those shown and says so.
 * `current` is false from a new load until it succeeds: the shifts shown may be from before a save.
 */
function useShiftData(role: unknown, loads: number): ShiftData & { loaded: boolean; failed: boolean; current: boolean } {
  const [data, setData] = useState<ShiftData>({ shifts: [], roles: [] });
  const [loaded, setLoaded] = useState(false);
  const [loadedFor, setLoadedFor] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/shifts")
      .then((response) => (response.ok ? (response.json() as Promise<ShiftData>) : null))
      .catch(() => null)
      .then((body) => {
        if (!live) return;
        if (body) {
          setData({ shifts: body.shifts, roles: body.roles ?? [] });
          setLoaded(true);
          setLoadedFor(loads);
          setFailed(false);
        } else setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [role, loads]);
  return { ...data, loaded, failed, current: loadedFor === loads };
}

/** The occupant's rest minimum for the shift form's warnings, or null until it loads (and if it can't). */
function useRestMinimum(): number | null {
  const [hours, setHours] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/home-settings")
      .then((response) => (response.ok ? (response.json() as Promise<{ settings: { restMinimumHours: number } }>) : null))
      .catch(() => null)
      .then((body) => {
        if (live && body) setHours(body.settings.restMinimumHours);
      });
    return () => {
      live = false;
    };
  }, []);
  return hours;
}

/** How many items each list shows, and adds with "Show more". */
const PAGE = 10;

type Events = NonNullable<ScheduleFeed["events"]>;

/** The events, loaded again whenever `refreshKey` changes or `retry` is called. A failed load keeps those shown and says so. */
function useEvents(refreshKey: unknown): { events: Events; loaded: boolean; failed: boolean; retry: () => void } {
  const [events, setEvents] = useState<Events>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/schedule-events")
      .then((response) => (response.ok ? (response.json() as Promise<{ events: Events }>) : null))
      .catch(() => null)
      .then((body) => {
        if (!live) return;
        if (body) {
          setEvents(body.events);
          setLoaded(true);
          setFailed(false);
        } else setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [refreshKey, tries]);
  return { events, loaded, failed, retry: () => setTries((n) => n + 1) };
}

/**
 * A job's pay periods: its pay schedule, this period (or a past job's last one)
 * and its payday, and the shifts, events and paydays linked to the job. No hours
 * or estimated pay for now (see the design's "Simpler for now").
 */
export function RolePayPeriods({ role, onEdit }: { role: WorkMapRole; onEdit: (panel: RoleSettingsPanel) => void }) {
  const store = usePaySchedules();
  // Shifts load again when one is changed or removed here.
  const [shiftLoads, setShiftLoads] = useState(0);
  // A refresh that fails keeps the shifts already shown; the list below only ever shows this job's.
  const { shifts, roles: shiftRoles, loaded: shiftsLoaded, failed: shiftsFailed, current: shiftsCurrent } = useShiftData(role, shiftLoads);
  const restMinimum = useRestMinimum();
  const retryShifts = () => setShiftLoads((count) => count + 1);
  // The shift open in its form: on a job's page too, since Schedule leaves out a past job's shifts.
  const [editingShift, setEditingShift] = useState<string | null>(null);
  const { events, loaded: eventsLoaded, failed: eventsFailed, retry: retryEvents } = useEvents(role);
  const format = useTimeFormat();
  // "Show more" starts fresh each visit: it pages a list, it isn't a view the occupant picks.
  const [nextShown, setNextShown] = useState(PAGE);
  const [pastShown, setPastShown] = useState(PAGE);
  // The payday opened to read or change, by its id; a payday opens in place, like Schedule's.
  const [openPayday, setOpenPayday] = useState<string | null>(null);
  const day = today();
  // The job page loads again after its settings are saved; the schedules and jobs load again with it.
  const { reload } = store;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else void reload();
  }, [role, reload]);
  const job = store.jobs.find((item) => item.id === role.id);
  // The schedule comes from the same load as the list below, so the two always agree.
  const schedule = store.schedules.find((item) => item.id === (job ? job.pay.payScheduleId : role.details.compensation.payScheduleId));

  const shown = job && schedule ? jobPeriod(job, schedule, day) : null;
  const shownStart = shown?.period.start;
  // From the start of the period holding the job's first day, so a payday moved back before that day is listed too.
  const paydaysFrom = job && schedule ? jobPaydaysFrom(job, schedule) : "";

  const { next, past, paidWith } = useMemo(() => {
    const ahead = paydayWindow(day);
    // From the job's first period; with no first day known, far enough back to hold the period shown above.
    const from = paydaysFrom || (shownStart && shownStart < ahead.from ? shownStart : ahead.from);
    const feed: ScheduleFeed = {
      opportunities: [],
      applications: [],
      interviews: [],
      offers: [],
      plans: [],
      shifts,
      events,
      // This job alone, so another job paid the same day can't widen the period its payday covers.
      pay: { schedules: store.schedules, jobs: store.jobs.filter((item) => item.id === role.id), changes: store.changes, from: from < ahead.to ? from : ahead.from, to: ahead.to },
    };
    // Every job each payday pays, as Schedule shows it: a payday moved here moves for all of them.
    const shared = scheduleItems({ ...feed, shifts: [], events: [], pay: { ...feed.pay!, jobs: store.jobs } });
    const paidWith = new Map(shared.filter((item) => item.kind === "pay").map((item) => [item.id, item.jobs ?? []]));
    // A past job's page keeps its own shifts, which Schedule leaves out.
    return { ...itemsForJob(scheduleItems(feed, { pastRoles: true }), role.id, day), paidWith };
  }, [shifts, events, store.schedules, store.jobs, store.changes, role.id, day, shownStart, paydaysFrom]);

  function row(item: ScheduleItem) {
    let what = item.title;
    if (item.kind === "pay") return paydayRow(item);
    else if (item.kind === "shift" && item.time && item.until) what = `${item.title} · ${clockRange(item.time, item.until, format)}`;
    else if (item.kind === "event" && item.span && item.span.count > 1) what = `${item.title} · ${rangeText(item.span.first, item.span.last)}`;
    if (item.kind === "shift")
      return (
        <li key={`${item.kind}-${item.id}-${item.day}`} className="role-pay-periods-item is-shift">
          {/* Until the shifts load again after a save, the one shown may be from before it: opening it would bring back the old values. */}
          <button type="button" className="role-pay-periods-open" disabled={!shiftsCurrent} onClick={() => setEditingShift(item.id)}>
            <span className="role-pay-periods-day">{rangeText(item.day, item.day)}</span>
            <span>{what}</span>
          </button>
        </li>
      );
    return (
      <li key={`${item.kind}-${item.id}-${item.day}`} className={`role-pay-periods-item is-${item.kind}`}>
        <span className="role-pay-periods-day">{rangeText(item.day, item.day)}</span>
        <span>{what}</span>
      </li>
    );
  }

  /** A payday: this job's mark on it, and opened, what changed and "Change this payday…". */
  function paydayRow(item: ScheduleItem) {
    const paying = store.schedules.find((s) => item.id.startsWith(`pay:${s.id}:`));
    const payday = item.payday ?? item.day;
    const change = paying ? changeFor(store.changes, paying.id, role.id, payday) : null;
    const moved = paying ? moveFor(store.changes, paying.id, payday) : null;
    const marks = [change ? paydayMark(change, job?.pay.currency || undefined) : "", moved ? "Moved" : ""].filter(Boolean);
    const what = [item.period ? `Payday · pays for ${periodDaysText(item.period)}` : "Payday", ...marks].join(" · ");
    const open = openPayday === item.id;
    return (
      <li key={`${item.kind}-${item.id}`} className={`role-pay-periods-item is-pay${open ? " is-open" : ""}`}>
        <button type="button" className="role-pay-periods-open" aria-expanded={open} onClick={() => setOpenPayday(open ? null : item.id)}>
          <span className="role-pay-periods-day">{rangeText(item.day, item.day)}</span>
          <span className="role-pay-periods-what">{what}</span>
        </button>
        {open && paying && job ? (
          <div className="role-pay-periods-change">
            {moved ? <p className="role-pay-periods-moved">{`Moved from ${paydayText(payday)}.`}</p> : null}
            <PaydayPanel
              schedule={paying}
              payday={payday}
              jobs={[job]}
              scheduleJobs={store.jobs.filter((other) => (paidWith.get(item.id) ?? item.jobs ?? []).includes(other.id))}
              changes={store.changes}
              onChanged={() => void reload()}
            />
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <section className="role-view-section role-pay-periods" aria-label="Pay periods">
      {store.failed ? (
        <div className="role-pay-periods-head" role="alert">
          <div>
            <b>Pay schedules couldn't be loaded.</b>
          </div>
          <button type="button" className="role-view-text" onClick={() => void store.reload()}>
            Try again
          </button>
        </div>
      ) : !store.loaded ? null : schedule ? (
        <div className="role-pay-periods-head">
          <div>
            <b>{schedule.name}</b>
            <span>{payScheduleSummary(schedule)}</span>
            {shown ? <span>{`${shown.label}: ${periodDaysText(shown.period)} · payday ${paydayText(shown.period.payday)}`}</span> : null}
          </div>
          <button type="button" className="role-view-text" aria-label="Change pay schedule" onClick={() => onEdit("pay")}>
            Change
          </button>
        </div>
      ) : (
        <div className="role-pay-periods-head">
          <div>
            <b>No pay schedule yet.</b>
            <span>Pick one in this job's pay settings.</span>
          </div>
          <button type="button" className="role-view-text" onClick={() => onEdit("pay")}>
            Open pay settings
          </button>
        </div>
      )}

      {eventsFailed ? (
        <p className="role-pay-periods-empty" role="alert">
          Events couldn't be loaded.{" "}
          <button type="button" className="role-view-text" onClick={retryEvents}>
            Try again
          </button>
        </p>
      ) : null}
      {shiftsFailed ? (
        <p className="role-pay-periods-empty" role="alert">
          Shifts couldn't be loaded.{" "}
          <button type="button" className="role-view-text" onClick={retryShifts}>
            Try again
          </button>
        </p>
      ) : null}
      {/* Empty only once what it lists has loaded; a failed load says so above instead. */}
      {store.loaded && eventsLoaded && !eventsFailed && shiftsLoaded && !shiftsFailed && next.length === 0 && past.length === 0 ? <p className="role-pay-periods-empty">Nothing on the calendar for this job.</p> : null}
      {next.length > 0 ? (
        <>
          <h3 className="role-pay-periods-title">Coming up</h3>
          <ul aria-label="Coming up for this job" className="role-pay-periods-list">
            {next.slice(0, nextShown).map(row)}
          </ul>
          {next.length > nextShown ? (
            <button type="button" className="role-view-text" aria-label="Show more coming up" onClick={() => setNextShown((n) => n + PAGE)}>
              Show more
            </button>
          ) : null}
        </>
      ) : null}
      {past.length > 0 ? (
        <>
          <h3 className="role-pay-periods-title">Past</h3>
          <ul aria-label="Past for this job" className="role-pay-periods-list">
            {past.slice(0, pastShown).map(row)}
          </ul>
          {past.length > pastShown ? (
            <button type="button" className="role-view-text" aria-label="Show more past" onClick={() => setPastShown((n) => n + PAGE)}>
              Show more
            </button>
          ) : null}
        </>
      ) : null}
      <ShiftForm
        feed={{ opportunities: [], applications: [], interviews: [], offers: [], plans: [], shifts }}
        roles={shiftRoles}
        editing={editingShift ? { shiftId: editingShift } : null}
        isOpen={editingShift !== null}
        onClose={() => {
          // Shift types saved in the form are there the next time it opens.
          setEditingShift(null);
          setShiftLoads((count) => count + 1);
        }}
        onSaved={() => {
          setEditingShift(null);
          setShiftLoads((count) => count + 1);
        }}
        restMinimumHours={restMinimum}
      />
    </section>
  );
}
