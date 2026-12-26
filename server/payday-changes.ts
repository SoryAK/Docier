/**
 * Payday changes kept on this computer: what happened on a payday, or a run of
 * them, for one job; or a schedule's payday moved to another day. Removing a
 * schedule removes its changes (see removePaySchedule).
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { addDays, periodsBetween, type PaySchedule } from "../core/pay-schedule";
import { PAYDAY_OUTCOMES, preparePaydayChange, type PaydayChange, type PaydayChangeError } from "../core/payday-changes";
import { listPaySchedules } from "./pay-schedules";
import { listPayJobs } from "./work-map";

type Row = {
  id: string;
  schedule_id: string;
  job_id: string | null;
  from_day: string;
  through_day: string | null;
  outcome: string;
  paid_on: string | null;
  amount: number | null;
  rate: number | null;
  note: string;
  created_at: string;
};

const fromRow = (row: Row): PaydayChange => ({
  id: row.id,
  scheduleId: row.schedule_id,
  jobId: row.job_id,
  from: row.from_day,
  through: row.through_day,
  outcome: row.outcome as PaydayChange["outcome"],
  paidOn: row.paid_on,
  amount: row.amount,
  rate: row.rate,
  note: row.note,
  createdAt: row.created_at,
});

export function listPaydayChanges(db: DatabaseSync, occupantId: string): PaydayChange[] {
  // In the order made; a restored row with an answer Docier doesn't know is left out.
  const rows = db.prepare("SELECT * FROM payday_changes WHERE occupant_id = ? ORDER BY created_at, rowid").all(occupantId) as Row[];
  return rows.filter((row) => (PAYDAY_OUTCOMES as readonly string[]).includes(row.outcome)).map(fromRow);
}

type Saved = { ok: true; change: PaydayChange } | { ok: false; error: PaydayChangeError | "pay-schedule-not-found" | "job-not-found" | "not-found" };

function save(db: DatabaseSync, occupantId: string, input: unknown, saved?: PaydayChange): Saved {
  const prepared = preparePaydayChange(input, randomUUID, new Date().toISOString(), saved);
  if (!prepared.ok) return prepared;
  const change = prepared.value;
  if (!listPaySchedules(db, occupantId).some((schedule) => schedule.id === change.scheduleId)) return { ok: false, error: "pay-schedule-not-found" };
  if (change.jobId && !listPayJobs(db, occupantId).some((job) => job.id === change.jobId)) return { ok: false, error: "job-not-found" };
  db.prepare(
    `INSERT INTO payday_changes (id, occupant_id, schedule_id, job_id, from_day, through_day, outcome, paid_on, amount, rate, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET schedule_id = excluded.schedule_id, job_id = excluded.job_id, from_day = excluded.from_day,
       through_day = excluded.through_day, outcome = excluded.outcome, paid_on = excluded.paid_on, amount = excluded.amount,
       rate = excluded.rate, note = excluded.note`,
  ).run(change.id, occupantId, change.scheduleId, change.jobId, change.from, change.through, change.outcome, change.paidOn, change.amount, change.rate, change.note, change.createdAt);
  return { ok: true, change };
}

export function addPaydayChange(db: DatabaseSync, occupantId: string, input: unknown): Saved {
  return save(db, occupantId, input);
}

export function changePaydayChange(db: DatabaseSync, occupantId: string, id: string, input: unknown): Saved {
  const saved = listPaydayChanges(db, occupantId).find((change) => change.id === id);
  if (!saved) return { ok: false, error: "not-found" };
  return save(db, occupantId, input, saved);
}

export function removePaydayChange(db: DatabaseSync, occupantId: string, id: string): boolean {
  return Number(db.prepare("DELETE FROM payday_changes WHERE id = ? AND occupant_id = ?").run(id, occupantId).changes) > 0;
}

/**
 * After a schedule changes, a change that covers none of its paydays any more
 * (a one-payday change or a move on a day it no longer pays) would be kept out
 * of sight with no way to reach it, so it goes. Runs that still cover a payday stay.
 */
export function dropStrandedChanges(db: DatabaseSync, occupantId: string, schedule: PaySchedule) {
  for (const change of listPaydayChanges(db, occupantId)) {
    if (change.scheduleId !== schedule.id) continue;
    const through = change.through ?? addDays(change.from, 400);
    const covers = periodsBetween(schedule, addDays(change.from, -40), addDays(through, 40)).some((period) => period.payday >= change.from && period.payday <= through);
    if (!covers) removePaydayChange(db, occupantId, change.id);
  }
}

/** A removed schedule's changes go with it. */
export function removeScheduleChanges(db: DatabaseSync, occupantId: string, scheduleId: string) {
  db.prepare("DELETE FROM payday_changes WHERE schedule_id = ? AND occupant_id = ?").run(scheduleId, occupantId);
}
