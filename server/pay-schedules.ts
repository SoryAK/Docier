/**
 * Pay schedules kept on this computer: add, change and remove them. Jobs link to one through
 * `payScheduleId` in their pay; removing a schedule clears it from those jobs in the same step.
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { legacyFrequency, preparePaySchedule, type PaySchedule, type PayScheduleError } from "../core/pay-schedule";
import { dropStrandedChanges, removeScheduleChanges } from "./payday-changes";
import { clearPaySchedule, followPaySchedule } from "./work-map";

type Row = {
  id: string;
  name: string;
  kind: string;
  period_start: string | null;
  month_days: string;
  every_days: number | null;
  payday_after: number;
  weekend: string;
  created_at: string;
};

function fromRow(row: Row): PaySchedule {
  let monthDays: number[] = [];
  try {
    const parsed = JSON.parse(row.month_days);
    if (Array.isArray(parsed)) monthDays = parsed.filter((day): day is number => typeof day === "number");
  } catch {
    monthDays = [];
  }
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as PaySchedule["kind"],
    periodStart: row.period_start,
    monthDays,
    everyDays: row.every_days,
    paydayAfter: row.payday_after,
    weekend: row.weekend as PaySchedule["weekend"],
    createdAt: row.created_at,
  };
}

export function listPaySchedules(db: DatabaseSync, occupantId: string): PaySchedule[] {
  const rows = db.prepare("SELECT * FROM pay_schedules WHERE occupant_id = ? ORDER BY name COLLATE NOCASE").all(occupantId) as Row[];
  return rows.map(fromRow);
}

function write(db: DatabaseSync, occupantId: string, schedule: PaySchedule) {
  db.prepare(
    `INSERT INTO pay_schedules (id, occupant_id, name, kind, period_start, month_days, every_days, payday_after, weekend, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, period_start = excluded.period_start,
       month_days = excluded.month_days, every_days = excluded.every_days, payday_after = excluded.payday_after, weekend = excluded.weekend`,
  ).run(
    schedule.id,
    occupantId,
    schedule.name,
    schedule.kind,
    schedule.periodStart,
    JSON.stringify(schedule.monthDays),
    schedule.everyDays,
    schedule.paydayAfter,
    schedule.weekend,
    schedule.createdAt,
  );
}

type Saved = { ok: true; schedule: PaySchedule } | { ok: false; error: PayScheduleError | "not-found" };

export function addPaySchedule(db: DatabaseSync, occupantId: string, input: unknown): Saved {
  const prepared = preparePaySchedule(input, listPaySchedules(db, occupantId), randomUUID, new Date().toISOString());
  if (!prepared.ok) return prepared;
  write(db, occupantId, prepared.value);
  return { ok: true, schedule: prepared.value };
}

export function changePaySchedule(db: DatabaseSync, occupantId: string, id: string, input: unknown): Saved {
  const all = listPaySchedules(db, occupantId);
  const saved = all.find((schedule) => schedule.id === id);
  if (!saved) return { ok: false, error: "not-found" };
  const prepared = preparePaySchedule(input, all, randomUUID, new Date().toISOString(), saved);
  if (!prepared.ok) return prepared;
  write(db, occupantId, prepared.value);
  followPaySchedule(db, occupantId, id, legacyFrequency(prepared.value.kind));
  dropStrandedChanges(db, occupantId, prepared.value);
  return { ok: true, schedule: prepared.value };
}

/** Removes a schedule and its payday changes, and clears it from its jobs, which keep its frequency. Returns those jobs' ids. */
export function removePaySchedule(db: DatabaseSync, occupantId: string, id: string): { ok: true; cleared: string[] } | { ok: false; error: "not-found" } {
  const saved = listPaySchedules(db, occupantId).find((schedule) => schedule.id === id);
  if (!saved) return { ok: false, error: "not-found" };
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM pay_schedules WHERE id = ? AND occupant_id = ?").run(id, occupantId);
    const cleared = clearPaySchedule(db, occupantId, id, legacyFrequency(saved.kind));
    removeScheduleChanges(db, occupantId, id);
    db.exec("COMMIT");
    return { ok: true, cleared };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
