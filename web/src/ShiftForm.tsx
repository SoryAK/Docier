import { clock, clockRange } from "@core/clock";
import { useTimeFormat } from "./time-format";
import { useEffect, useState, type ReactNode } from "react";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { clashesFor, endsOpenRepeat, hasLaterInSeries, localDay, scheduleItems, type ScheduleFeed } from "@core/home-schedule";
import { restAmount, restGapFor } from "@core/shift-week";
import { isOvernight, openRepeatDays, prepareRepeat, shiftTimes } from "@core/role-shifts";
import { attempt, FormDialog, FormError, RequestError, send, useSaveGuard } from "./ScheduleForms";

/** A current role a shift can belong to, with its named shifts. */
export type ShiftRole = {
  id: string;
  title: string;
  organization: string;
  current: boolean;
  namedShifts: Array<{ id: string; name: string; start: string; end: string }>;
};

const CUSTOM_TIMES = "__custom__";
const REPEAT_CHOICES = [
  { value: "none", label: "Doesn't repeat" },
  { value: "weekly", label: "Every week" },
];
const END_CHOICES = [
  { value: "never", label: "No end date" },
  { value: "date", label: "On a date" },
];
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
  onSaving,
  onPicked,
  restMinimumHours,
  onSetUpShifts,
  kinds,
  seed,
}: {
  feed: ScheduleFeed;
  roles: ShiftRole[];
  editing: { shiftId: string } | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** When a save or removal starts and when it lands. */
  onSaving?: (saving: boolean) => void;
  /** When a pick is made in one of its choosers, which fires no input event of its own. */
  onPicked?: () => void;
  /** The rest minimum, or null until it has loaded: no rest warning until then. */
  restMinimumHours: number | null;
  /** Opens a role's named shifts in its settings. Without it, the form doesn't offer to. */
  onSetUpShifts?: (roleId: string) => void;
  /** Event · Shift · Task, shown only when adding. */
  kinds?: ReactNode;
  /** What a new shift starts with: the picked day. */
  seed?: { day?: string };
}) {
  const timeFormat = useTimeFormat();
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
  const [repeats, setRepeats] = useState<"none" | "weekly">("none");
  const [ends, setEnds] = useState<"never" | "date">("never");
  const [repeatUntil, setRepeatUntil] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const guard = useSaveGuard(onSaving);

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
    setDay(found ? found.day : (seed?.day ?? ""));
    setStart(found?.start ?? "");
    setEnd(found?.end ?? "");
    setNote(found?.note ?? "");
    setRepeats("none");
    setEnds("never");
    setRepeatUntil("");
    setMessage(null);
    setRemoving(false);
    guard.release();
    // Reset when the form opens, or opens on another shift.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editing?.shiftId]);

  function pickRole(next: string) {
    onPicked?.();
    setRole(next);
    setNamed(CUSTOM_TIMES);
  }

  function pickShift(next: string) {
    onPicked?.();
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
    if (!found && repeats === "weekly" && ends === "date" && !repeatUntil) {
      setMessage("Choose the last day it repeats.");
      return;
    }
    const body = { day, start, end, name: name.trim(), note };
    // A weekly repeat ends on a date, or has none and Docier keeps it a year ahead.
    const repeat = repeats === "none" ? {} : ends === "never" ? { repeatOpen: true } : { repeatUntil };
    await attempt(
      guard,
      setMessage,
      shiftError("Could not save that shift."),
      () =>
        (found
          ? send(`/api/shifts/${found.id}`, "PUT", { roleId: role, ...body })
          : send(`/api/roles/${role}/shifts`, "POST", { ...body, ...repeat })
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

  const inSeries = found !== null && (found.series_size > 1 || found.repeat_open === true);
  // "The later ones" only when there are some: the last shift of a repeat has none,
  // unless the repeat never ends, and choosing it ends the repeat.
  const hasLater = found !== null && hasLaterInSeries(feed.shifts ?? [], found.id);
  // The only shift left of a repeat that never ends takes the repeat with it, so it says so.
  const endsRepeat = found !== null && endsOpenRepeat(feed.shifts ?? [], found.id);
  const removeTitle = !found
    ? undefined
    : inSeries
      ? `Remove ${found.name ? `the ${found.name} shift` : "the shift"} on ${shiftDayName(found.day)}${endsRepeat ? " and end its weekly repeat" : ""}?`
      : "Remove this shift?";
  const repeat =
    found || repeats === "none" || !day
      ? null
      : ends === "never"
        ? ({ ok: true, days: openRepeatDays(day, localDay(new Date())) } as const)
        : repeatUntil
          ? prepareRepeat(day, repeatUntil)
          : null;
  const adds = repeat?.ok && ends === "date" ? repeat.days.length : 0;
  const overnight = Boolean(start && end) && isOvernight(start, end);
  // Overlaps are a warning only: the shift still saves.
  const overlaps =
    noRoles || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !start || !end || start === end
      ? []
      : clashesFor(scheduleItems(feed), { days: repeat?.ok ? repeat.days : [day], start, end }, found?.id);
  // Short rest is a warning only too.
  const shortRest =
    restMinimumHours === null || restMinimumHours <= 0 || noRoles || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !start || !end || start === end
      ? []
      : restGapFor(scheduleItems(feed), { days: repeat?.ok ? repeat.days : [day], start, end }, restMinimumHours, found?.id);
  const shiftOptions = [
    ...namedShifts.map((item) => ({ value: item.id, label: `${item.name} · ${shiftTimes(item.start, item.end, timeFormat)}` })),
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
      kinds={found ? undefined : kinds}
      width={620}
    >
      {noRoles ? (
        <p>Shifts belong to a role you're in now. Mark a role as current to add shifts.</p>
      ) : (
        <VStack gap={3}>
          <FormError message={message} />
          <div className="sched-form-row">
            <Selector label="Role" placeholder="Choose a role" value={role} onChange={pickRole} options={roleChoices} />
            <Selector label="Shift" value={named} onChange={pickShift} options={shiftOptions} />
          </div>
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
          <div className={named === CUSTOM_TIMES ? "sched-form-row" : undefined}>
            {named === CUSTOM_TIMES ? <TextInput label="Name" value={name} onChange={setName} /> : null}
            <TextInput label="Note" value={note} onChange={setNote} />
          </div>
          <div className="sched-form-row is-three">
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
          </div>
          {found ? null : (
            <div className="sched-form-row is-three">
              <Selector label="Repeat" value={repeats} onChange={(next) => {
                onPicked?.();
                setRepeats(next === "weekly" ? "weekly" : "none");
              }} options={REPEAT_CHOICES} />
              {repeats === "weekly" ? (
                <Selector label="Ends" value={ends} onChange={(next) => {
                  onPicked?.();
                  setEnds(next === "date" ? "date" : "never");
                }} options={END_CHOICES} />
              ) : null}
              {repeats === "weekly" && ends === "date" ? (
                <div className="sched-field">
                  <label htmlFor="shift-repeat">Until</label>
                  <input id="shift-repeat" type="date" value={repeatUntil} aria-describedby={adds > 0 ? "shift-repeat-note" : undefined} onChange={(event) => setRepeatUntil(event.target.value)} />
                  {adds > 0 ? <small id="shift-repeat-note">{`Adds ${adds} ${adds === 1 ? "shift" : "shifts"}`}</small> : null}
                </div>
              ) : null}
            </div>
          )}
          {!found && repeats === "weekly" && ends === "never" ? <p className="sched-note">Every week, kept a year ahead</p> : null}
          {overlaps.length > 0 ? (
            <ul className="sched-clash-warn">
              {overlaps.slice(0, 3).map((clash) => (
                <li key={`${clash.with.id}-${clash.from}`}>{`Overlaps ${clash.with.title} · ${clash.with.detail} on ${shiftDayName(clash.with.day)}, ${clockRange(clash.from, clash.to, timeFormat)}`}</li>
              ))}
              {overlaps.length > 3 ? <li>{`and ${overlaps.length - 3} more`}</li> : null}
            </ul>
          ) : null}
          {shortRest.length > 0 ? (
            <ul className="sched-rest-warn">
              {shortRest.slice(0, 3).map((gap) => {
                const amount = restAmount(gap.minutes);
                const rest = amount ? `Only ${amount} rest` : "No rest";
                return (
                  <li key={`${gap.with.id}-${gap.side}`}>
                    {gap.side === "after"
                      ? `${rest} after ${gap.with.title} on ${shiftDayName(gap.with.day)}, ends ${clock(gap.with.until ?? "", timeFormat)}`
                      : `${rest} before ${gap.with.title} on ${shiftDayName(gap.with.day)}, starts ${clock(gap.with.time ?? "", timeFormat)}`}
                  </li>
                );
              })}
              {shortRest.length > 3 ? <li>{`and ${shortRest.length - 3} more`}</li> : null}
            </ul>
          ) : null}
        </VStack>
      )}
    </FormDialog>
  );
}
