/**
 * Adding, changing and removing a pay schedule where it's picked: a box that opens in place,
 * with the same fields to add and to change, and a question before removing.
 */
import { Button } from "@astryxdesign/core/Button";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useEffect, useId, useRef, useState } from "react";
import { jobName, type PayJob } from "@core/pay-jobs";
import {
  EVERY_DAYS_MAX,
  PAYDAY_AFTER_MAX,
  PAY_SCHEDULE_KINDS,
  PAY_SCHEDULE_KIND_LABEL,
  PAY_SCHEDULE_NAME_MAX,
  WEEKEND_RULES,
  WEEKEND_RULE_LABEL,
  addDays,
  payScheduleKindText,
  periodsBetween,
  type PayPeriod,
  type PaySchedule,
  type PayScheduleKind,
  type WeekendRule,
} from "@core/pay-schedule";
import type { PayScheduleInput, PayScheduleSaved } from "./pay-schedules-store";
import "./pay-schedules.css";

/** Today as a local day, YYYY-MM-DD. */
export function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function asDate(day: string): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

/** "Thu, Dec 24". */
export function paydayText(day: string): string {
  return asDate(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** "Dec 6 – Dec 19": the days a period ran. */
export function periodDaysText(period: { start: string; end: string }): string {
  const short = (day: string) => asDate(day).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${short(period.start)} – ${short(period.end)}`;
}

/** "Dec 6 – Dec 19 · paid Thu, Dec 24". */
export function periodText(period: PayPeriod): string {
  return `${periodDaysText(period)} · paid ${paydayText(period.payday)}`;
}

/** The next periods whose payday is today or later. */
export function nextPeriods(schedule: PaySchedule, count: number, from = today()): PayPeriod[] {
  return periodsBetween(schedule, from, addDays(from, 120)).slice(0, count);
}

/** "Every two weeks · next payday Thu, Dec 24". */
export function nextPaydayLine(schedule: PaySchedule): string {
  const next = nextPeriods(schedule, 1)[0];
  return next ? `${payScheduleKindText(schedule)} · next payday ${paydayText(next.payday)}` : payScheduleKindText(schedule);
}

const NAME_ERROR: Record<string, string> = {
  "name-required": "Give the schedule a name.",
  "name-too-long": `Keep the name to ${PAY_SCHEDULE_NAME_MAX} characters.`,
};
const FIELD_ERROR: Record<string, string> = {
  "period-start-invalid": "Pick a day a pay period started.",
  "month-days-invalid": "Pick days of the month from 1 to 31, two different ones for twice a month.",
  "every-days-invalid": `Every runs from 1 to ${EVERY_DAYS_MAX} days.`,
  "payday-after-invalid": `Payday runs from 0 to ${PAYDAY_AFTER_MAX} days after the period ends.`,
};

type Draft = {
  name: string;
  kind: PayScheduleKind;
  periodStart: string;
  first: number | null;
  second: number | null;
  everyDays: number | null;
  paydayAfter: number | null;
  weekend: WeekendRule;
};

function draftOf(schedule?: PaySchedule): Draft {
  return {
    name: schedule?.name ?? "",
    kind: schedule?.kind ?? "biweekly",
    periodStart: schedule?.periodStart ?? "",
    first: schedule?.monthDays[0] ?? 1,
    second: schedule?.kind === "semimonthly" ? (schedule.monthDays[1] ?? 16) : 16,
    everyDays: schedule?.everyDays ?? 10,
    paydayAfter: schedule?.paydayAfter ?? 5,
    weekend: schedule?.weekend ?? "friday-before",
  };
}

function inputOf(draft: Draft): PayScheduleInput {
  const startsOnDay = draft.kind === "weekly" || draft.kind === "biweekly" || draft.kind === "every-n-days";
  return {
    name: draft.name.trim(),
    kind: draft.kind,
    periodStart: startsOnDay ? draft.periodStart : null,
    monthDays: draft.kind === "semimonthly" ? [draft.first ?? 0, draft.second ?? 0] : draft.kind === "monthly" ? [draft.first ?? 0] : [],
    everyDays: draft.kind === "every-n-days" ? draft.everyDays : null,
    paydayAfter: draft.paydayAfter ?? 0,
    weekend: draft.weekend,
  };
}

/** A schedule the preview can use, or null while a needed field is empty. */
function previewOf(draft: Draft): PaySchedule | null {
  const input = inputOf(draft);
  if (input.periodStart !== null && !/^\d{4}-\d{2}-\d{2}$/.test(input.periodStart)) return null;
  if (input.monthDays.some((day) => day < 1 || day > 31)) return null;
  if (input.kind === "semimonthly" && input.monthDays[0] === input.monthDays[1]) return null;
  if (input.kind === "every-n-days" && (!input.everyDays || input.everyDays < 1 || input.everyDays > EVERY_DAYS_MAX)) return null;
  if (input.paydayAfter < 0 || input.paydayAfter > PAYDAY_AFTER_MAX) return null;
  const monthDays = input.monthDays.slice().sort((a, b) => a - b);
  return { ...input, monthDays, id: "preview", createdAt: "" };
}

/** The fields to add a schedule, or to change `schedule`. Saves on its own, apart from the form it sits in. */
export function PayScheduleFields({
  schedule,
  others,
  onSave,
  onSaved,
  onCancel,
  onSaving,
  onSavedAfterClose,
  onFailedAfterClose,
}: {
  schedule?: PaySchedule;
  /** Every kept schedule, to name the one a taken name belongs to. */
  others: PaySchedule[];
  onSave: (input: PayScheduleInput, id?: string) => Promise<PayScheduleSaved>;
  onSaved: (schedule: PaySchedule) => void;
  onCancel: () => void;
  /** Told while a save is on its way, so the job's own Save waits for it. */
  onSaving?: (saving: boolean) => void;
  /** A save finished after this editor was closed: the list changed, but the job's pick stays as it is now. */
  onSavedAfterClose?: (schedule: PaySchedule) => void;
  /** A save failed after this editor was closed, so its own message can't show: told the name it was saving under. */
  onFailedAfterClose?: (name: string) => void;
}) {
  const [draft, setDraft] = useState(() => draftOf(schedule));
  const [error, setError] = useState<{ field: "name" | "fields" | "form"; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const startId = useId();
  // Open until it unmounts: picking another schedule, switching section or opening another editor closes it.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const edit = (patch: Partial<Draft>) => {
    if (saving) return;
    setDraft((current) => ({ ...current, ...patch }));
    setError(null);
  };
  const preview = previewOf(draft);
  const periods = preview ? nextPeriods(preview, 3) : [];
  const startsOnDay = draft.kind === "weekly" || draft.kind === "biweekly" || draft.kind === "every-n-days";
  const title = schedule ? `Change ${schedule.name}` : "New pay schedule";

  async function save() {
    setSaving(true);
    onSaving?.(true);
    try {
      const saved = await onSave(inputOf(draft), schedule?.id);
      if (saved.ok) {
        if (open.current) onSaved(saved.schedule);
        else onSavedAfterClose?.(saved.schedule);
        return;
      }
      if (!open.current) {
        onFailedAfterClose?.(draft.name.trim() || schedule?.name || "");
        return;
      }
      if (saved.error === "name-taken") {
        const name = draft.name.trim();
        const kept = others.find((other) => other.name.toLocaleLowerCase() === name.toLocaleLowerCase())?.name ?? name;
        setError({ field: "name", message: `You already have a pay schedule called ${kept}.` });
      }
      else if (NAME_ERROR[saved.error]) setError({ field: "name", message: NAME_ERROR[saved.error]! });
      else if (FIELD_ERROR[saved.error]) setError({ field: "fields", message: FIELD_ERROR[saved.error]! });
      else setError({ field: "form", message: "The pay schedule could not be saved. Try again." });
    } finally {
      setSaving(false);
      onSaving?.(false);
    }
  }

  return (
    // Locked while it saves: the request holds the draft as it was, and the editor closes once it's saved.
    <fieldset className="pay-sched-box" disabled={saving}>
      <legend>{title}</legend>
      <div className="pay-sched-grid">
        <div className="pay-sched-wide">
          <TextInput
            label="Name"
            size="sm"
            width="100%"
            placeholder="e.g. Penn biweekly"
            value={draft.name}
            onChange={(name) => edit({ name })}
            status={error?.field === "name" ? { type: "error", message: error.message } : undefined}
          />
        </div>
        <div className="pay-sched-wide">
        <Selector
          label="How often"
          size="sm"
          width="100%"
          value={draft.kind}
          onChange={(value) => typeof value === "string" && edit({ kind: value as PayScheduleKind })}
          options={PAY_SCHEDULE_KINDS.map((kind) => ({ value: kind, label: PAY_SCHEDULE_KIND_LABEL[kind] }))}
        />
        </div>
        {draft.kind === "every-n-days" ? (
          <NumberInput label="Every" size="sm" width="100%" isIntegerOnly min={1} max={EVERY_DAYS_MAX} units="days" value={draft.everyDays} onChange={(everyDays) => edit({ everyDays })} />
        ) : null}
        {startsOnDay ? (
          <div className="pay-sched-field">
            <label htmlFor={startId}>Period start</label>
            <input id={startId} type="date" value={draft.periodStart} onChange={(event) => edit({ periodStart: event.target.value })} />
          </div>
        ) : draft.kind === "semimonthly" ? (
          <>
            <NumberInput label="First day" size="sm" width="100%" isIntegerOnly min={1} max={31} value={draft.first} onChange={(first) => edit({ first })} />
            <NumberInput label="Second day" size="sm" width="100%" isIntegerOnly min={1} max={31} value={draft.second} onChange={(second) => edit({ second })} />
          </>
        ) : (
          <NumberInput label="Day of the month" size="sm" width="100%" isIntegerOnly min={1} max={31} value={draft.first} onChange={(first) => edit({ first })} />
        )}
        <NumberInput
          label="Payday"
          size="sm"
          width="100%"
          isIntegerOnly
          min={0}
          max={PAYDAY_AFTER_MAX}
          units="days after"
          value={draft.paydayAfter}
          onChange={(paydayAfter) => edit({ paydayAfter })}
        />
        <div className="pay-sched-wide">
        <Selector
          label="If payday is a weekend"
          size="sm"
          width="100%"
          value={draft.weekend}
          onChange={(value) => typeof value === "string" && edit({ weekend: value as WeekendRule })}
          options={WEEKEND_RULES.map((rule) => ({ value: rule, label: WEEKEND_RULE_LABEL[rule] }))}
        />
        </div>
      </div>
      {draft.kind === "semimonthly" || draft.kind === "monthly" ? (
        <p className="pay-sched-note">A day past a month's end is that month's last day.</p>
      ) : null}
      {periods.length > 0 ? (
        <div className="pay-sched-preview">
          <p className="pay-sched-note">Next paydays</p>
          <ul>
            {periods.map((period) => (
              <li key={period.start}>{periodText(period)}</li>
            ))}
          </ul>
        </div>
      ) : startsOnDay ? (
        <p className="pay-sched-note">Pick a day a pay period started to see the next paydays.</p>
      ) : null}
      {error && error.field !== "name" ? (
        <p className="pay-sched-error" role="alert">
          {error.message}
        </p>
      ) : null}
      <div className="pay-sched-btns">
        <Button label="Cancel" size="sm" variant="secondary" isDisabled={saving} onClick={onCancel} />
        <Button label="Save schedule" size="sm" variant="primary" isDisabled={saving} onClick={() => void save()} />
      </div>
    </fieldset>
  );
}

/** "They'll keep paying every two weeks, with no dates." */
function keepText(schedule: PaySchedule): string {
  return schedule.kind === "every-n-days" ? "They'll keep their pay, with no dates." : `They'll keep paying ${payScheduleKindText(schedule).toLowerCase()}, with no dates.`;
}

/** Asks before removing a schedule, naming the jobs that use it. */
export function RemovePayScheduleAsk({
  schedule,
  jobs,
  usageKnown = true,
  onRemove,
  onKeep,
}: {
  schedule: PaySchedule;
  jobs: PayJob[];
  /** Whether `jobs` came from a load that worked; if not, it can't say no job uses the schedule. */
  usageKnown?: boolean;
  onRemove: () => Promise<boolean>;
  onKeep: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const using = jobs.filter((job) => job.pay.payScheduleId === schedule.id);
  const text = !usageKnown
    ? `${using.length ? "Used by this job. Docier couldn't check which other jobs use it." : "Docier couldn't check which jobs use it."} ${keepText(schedule).replace("They'll", "Any that use it will")}`
    : using.length === 0
      ? "No job uses it."
      : `Used by ${using.length} job${using.length === 1 ? "" : "s"}: ${using.map((job) => jobName(job)).join(", ")}. ${using.length === 1 ? keepText(schedule).replace("They'll", "It'll") : keepText(schedule)}`;
  return (
    <fieldset className="pay-sched-box is-danger">
      <legend>{`Remove ${schedule.name}?`}</legend>
      <p className="pay-sched-note">{text}</p>
      {failed ? (
        <p className="pay-sched-error" role="alert">
          The pay schedule could not be removed. Try again.
        </p>
      ) : null}
      <div className="pay-sched-btns">
        <Button label="Keep it" size="sm" variant="secondary" isDisabled={busy} onClick={onKeep} />
        <Button
          label="Remove schedule"
          size="sm"
          variant="primary"
          isDisabled={busy}
          onClick={async () => {
            setBusy(true);
            const ok = await onRemove();
            setBusy(false);
            setFailed(!ok);
          }}
        />
      </div>
    </fieldset>
  );
}
