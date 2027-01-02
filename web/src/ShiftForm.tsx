import { clock, clockRange } from "@core/clock";
import { useTimeFormat } from "./time-format";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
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

type ShiftType = ShiftRole["namedShifts"][number];

/** The Shift list's last choice: make a new shift type. */
const NEW_TYPE = "__new__";
/** A changed shift whose name and times no longer match one of its job's types. */
const STORED = "__stored__";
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

/** What a job is called in a sentence: its organization, or its title when it has none. */
function jobName(role: ShiftRole | undefined): string {
  return role ? role.organization || role.title : "";
}

function typeError(job: string, name: string) {
  return (error: unknown) => {
    const code = error instanceof RequestError ? error.code : null;
    if (code === "shift-name-taken") return `${job} already has a “${name}” shift type.`;
    if (code === "shift-name-required") return "Name the shift type.";
    if (code === "shift-time-invalid") return "Choose a start and an end time.";
    return "Could not save that shift type.";
  };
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
  onTypesSaved,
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
  /** After the form saves a job's shift types, so the next time it opens it knows them. */
  onTypesSaved?: (roleId: string, types: ShiftRole["namedShifts"]) => void;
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
  const [named, setNamed] = useState("");
  /** Picking a type, making a new one, or changing the picked one. */
  const [mode, setMode] = useState<"pick" | "new" | "edit">("pick");
  const [keep, setKeep] = useState(true);
  const [typeName, setTypeName] = useState("");
  /** Each job's types as this form last saved them, ahead of the next reload. */
  const [kept, setKept] = useState<Record<string, ShiftType[]>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const shiftRow = useRef<HTMLDivElement>(null);
  const typeArea = useRef<HTMLDivElement>(null);
  /** Where the keyboard goes once the type box has opened or closed: its links and fields come and go under it. */
  const focusNext = useRef<"name" | "shift" | "change" | null>(null);

  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    // After the list has closed and handed the keyboard back to itself.
    setTimeout(() => {
      if (target === "name") typeArea.current?.querySelector<HTMLInputElement>("fieldset input")?.focus();
      if (target === "change") typeArea.current?.querySelector<HTMLButtonElement>(".sched-type-links button")?.focus();
      if (target === "shift") shiftRow.current?.querySelectorAll<HTMLElement>("[role=\"combobox\"]")[1]?.focus();
    }, 0);
  });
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

  const typesFor = (roleId: string): ShiftType[] => kept[roleId] ?? roles.find((item) => item.id === roleId)?.namedShifts ?? [];
  const namedShifts = typesFor(role);
  const job = jobName(roles.find((item) => item.id === role));
  const picked = namedShifts.find((item) => item.id === named);
  // A job with no types opens straight on a new one.
  const shown = mode === "pick" && role && namedShifts.length === 0 && named !== STORED ? "new" : mode;
  const storedChoice =
    found && found.role_id === role && !namedShifts.some((item) => item.name === found.name && item.start === found.start && item.end === found.end)
      ? found
      : null;

  useEffect(() => {
    if (!isOpen) return;
    const roleId = found?.role_id ?? (current.length === 1 ? current[0]!.id : "");
    const types = roles.find((item) => item.id === roleId)?.namedShifts ?? [];
    const match = found ? types.find((item) => item.name === found.name && item.start === found.start && item.end === found.end) : types[0];
    setRole(roleId);
    setNamed(match?.id ?? (found ? STORED : ""));
    setMode("pick");
    setKeep(true);
    setTypeName("");
    setKept({});
    setNotice(null);
    setName(found?.name ?? match?.name ?? "");
    setDay(found ? found.day : (seed?.day ?? ""));
    setStart(found?.start ?? match?.start ?? "");
    setEnd(found?.end ?? match?.end ?? "");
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

  /** Picks a type, and takes its name and times; nothing picked when there is none. */
  function takeType(type: ShiftType | undefined) {
    setNamed(type?.id ?? "");
    if (!type) return;
    setName(type.name);
    setStart(type.start);
    setEnd(type.end);
  }

  function pickRole(next: string) {
    onPicked?.();
    setRole(next);
    setKeep(true);
    setMode("pick");
    setNotice(null);
    setMessage(null);
    const first = typesFor(next)[0];
    takeType(first);
    if (!first) setName("");
  }

  function pickShift(next: string) {
    onPicked?.();
    setNotice(null);
    setMessage(null);
    if (next === NEW_TYPE) {
      setMode("new");
      focusNext.current = "name";
      setName("");
      setKeep(true);
      return;
    }
    if (next === STORED && found) {
      setMode("pick");
      setNamed(STORED);
      setName(found.name);
      setStart(found.start);
      setEnd(found.end);
      return;
    }
    setMode("pick");
    takeType(namedShifts.find((item) => item.id === next));
  }

  function backToList() {
    setMode("pick");
    setMessage(null);
    takeType(picked ?? namedShifts[0]);
    focusNext.current = "shift";
  }

  function changeType() {
    if (!picked) return;
    setTypeName(picked.name);
    setStart(picked.start);
    setEnd(picked.end);
    setNotice(null);
    setMessage(null);
    setMode("edit");
    focusNext.current = "name";
  }

  function cancelChange() {
    setMode("pick");
    setMessage(null);
    takeType(picked);
    focusNext.current = "change";
  }

  /** Whether the job has another type by this name, case ignored. */
  function taken(typeNameNow: string, except?: string): boolean {
    const wanted = typeNameNow.toLowerCase();
    return namedShifts.some((item) => item.id !== except && item.name.toLowerCase() === wanted);
  }

  /** Saves the job's whole list of types, the records role settings shows too. */
  async function saveTypes(list: Array<Omit<ShiftType, "id"> & { id?: string }>): Promise<ShiftType[]> {
    const response = await send(`/api/work-map/roles/${encodeURIComponent(role)}/shift-types`, "PUT", { shifts: list });
    const saved = ((await response.json()) as { shifts: ShiftType[] }).shifts;
    setKept((all) => ({ ...all, [role]: saved }));
    onTypesSaved?.(role, saved);
    return saved;
  }

  async function saveType() {
    if (!picked || guard.busy.current) return;
    const next = typeName.trim();
    if (!next) {
      setMessage("Name the shift type.");
      return;
    }
    if (taken(next, picked.id)) {
      setMessage(`${job} already has a “${next}” shift type.`);
      return;
    }
    await attempt(
      guard,
      setMessage,
      typeError(job, next),
      () => saveTypes(namedShifts.map((item) => (item.id === picked.id ? { ...item, name: next, start, end } : item))).then(() => undefined),
      () => {
        guard.release();
        setMode("pick");
        setMessage(null);
        setName(next);
        setNotice(`Saved “${next}” in ${job}'s shift types`);
        focusNext.current = "change";
      },
    );
  }

  async function removeType() {
    if (!picked || guard.busy.current) return;
    await attempt(
      guard,
      setMessage,
      "Could not remove that shift type.",
      async () => {
        const left = await saveTypes(namedShifts.filter((item) => item.id !== picked.id));
        if (found) {
          // A changed shift keeps its own name and times; it shows as its own choice now.
          const still = left.find((item) => item.name === found.name && item.start === found.start && item.end === found.end);
          setNamed(still?.id ?? STORED);
          setName(found.name);
          setStart(found.start);
          setEnd(found.end);
          focusNext.current = still ? "change" : "shift";
        } else {
          takeType(left[0]);
          if (!left[0]) setName("");
          focusNext.current = left[0] ? "change" : "name";
        }
      },
      () => {
        guard.release();
        setMessage(null);
        setNotice(`Removed “${picked.name}” from ${job}'s shift types`);
      },
    );
  }

  async function save() {
    if (guard.busy.current || shown === "edit") return;
    if (!role) {
      setMessage("Choose a role.");
      return;
    }
    if (!found && repeats === "weekly" && ends === "date" && !repeatUntil) {
      setMessage("Choose the last day it repeats.");
      return;
    }
    const shiftName = name.trim();
    if (shown === "new") {
      if (!shiftName) {
        setMessage("Name the shift type.");
        return;
      }
      if (keep) {
        if (taken(shiftName)) {
          setMessage(`${job} already has a “${shiftName}” shift type.`);
          return;
        }
        // The type is kept first; if the shift is then refused, the type stays picked.
        guard.start();
        try {
          const saved = await saveTypes([...namedShifts, { name: shiftName, start, end }]);
          setMode("pick");
          setNamed(saved.find((item) => item.name.toLowerCase() === shiftName.toLowerCase())?.id ?? "");
        } catch (error) {
          setMessage(typeError(job, shiftName)(error));
          guard.release();
          return;
        }
        guard.release();
      }
    }
    const body = { day, start, end, name: shiftName, note };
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
    ...(storedChoice
      ? [{ value: STORED, label: `${storedChoice.name || "This shift"} · ${shiftTimes(storedChoice.start, storedChoice.end, timeFormat)}` }]
      : []),
    ...namedShifts.map((item) => ({ value: item.id, label: `${item.name} · ${shiftTimes(item.start, item.end, timeFormat)}` })),
    { value: NEW_TYPE, label: "＋ New shift type…" },
  ];

  return (
    <FormDialog
      title={found ? "Change shift" : "New shift"}
      label="Shift"
      isOpen={isOpen}
      onClose={onClose}
      saving={guard.saving}
      canSave={!noRoles}
      saveHeld={shown === "edit"}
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
          <div ref={shiftRow} className="sched-form-row">
            <Selector label="Role" placeholder="Choose a role" value={role} onChange={pickRole} options={roleChoices} />
            <Selector
              label="Shift"
              placeholder="Choose a shift"
              value={shown === "new" ? NEW_TYPE : named}
              onChange={pickShift}
              options={shiftOptions}
              isDisabled={shown === "edit"}
            />
          </div>
          <div ref={typeArea} className="sched-type-area">
          {shown === "pick" && picked ? (
            <div className="sched-type-links">
              <button type="button" className="sched-link" onClick={changeType}>{`Change “${picked.name}”`}</button>
              <button type="button" className="sched-link is-danger" onClick={() => void removeType()}>
                Remove it
              </button>
            </div>
          ) : null}
          {notice ? (
            <p className="sched-note" role="status">
              {notice}
            </p>
          ) : null}
          {shown !== "pick" ? (
            <fieldset className="sched-type-box">
              <legend>{shown === "edit" && picked ? `Change “${picked.name}”` : "New shift type"}</legend>
              <VStack gap={2}>
                {shown === "new" && namedShifts.length === 0 ? (
                  <p className="sched-note">{`${job} has no shift types yet. Name this one, and it is there next time.`}</p>
                ) : null}
                {shown === "edit" ? (
                  <>
                    <TextInput label="Name" placeholder="e.g. Weekend, Overtime, Split" value={typeName} onChange={setTypeName} />
                    <p className="sched-note">Its times are the Start and End below.</p>
                  </>
                ) : (
                  <TextInput label="Name" placeholder="e.g. Weekend, Overtime, Split" value={name} onChange={setName} />
                )}
                {shown === "edit" ? (
                  <div className="sched-type-btns">
                    <Button label="Cancel" variant="secondary" isDisabled={guard.saving} onClick={cancelChange} />
                    <Button label="Save type" variant="primary" isDisabled={guard.saving} onClick={() => void saveType()} />
                  </div>
                ) : (
                  <>
                    <CheckboxInput label={`Keep it in ${job}'s shift types`} value={keep} onChange={setKeep} />
                    {namedShifts.length > 0 ? (
                      <div className="sched-type-links">
                        <button type="button" className="sched-link" onClick={backToList}>
                          Back to the list
                        </button>
                      </div>
                    ) : null}
                  </>
                )}
              </VStack>
            </fieldset>
          ) : null}
          </div>
          <TextInput label="Note" value={note} onChange={setNote} />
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
