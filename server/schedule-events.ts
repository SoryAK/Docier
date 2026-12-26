import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { prepareEvent, type PreparedEvent } from "../core/schedule-events";
import { CareerManagementStoreError } from "./career-management";

export type EventRow = {
  id: string;
  title: string;
  first: string;
  last: string;
  /** Both null for an all-day event. */
  start: string | null;
  end: string | null;
  note: string;
  role_id: string | null;
  role_title: string | null;
  organization: string | null;
};

type JoinedEvent = {
  id: string;
  title: string;
  first_day: string;
  last_day: string;
  start_time: string | null;
  end_time: string | null;
  note: string;
  role_id: string | null;
  role_title: string | null;
  organization: string | null;
};

const COLUMNS = `e.id, e.title, e.first_day, e.last_day, e.start_time, e.end_time, e.note, e.role_id,
  w.title AS role_title, w.company AS organization`;

function mapEvent(row: JoinedEvent): EventRow {
  return {
    id: row.id,
    title: row.title,
    first: row.first_day,
    last: row.last_day,
    start: row.start_time,
    end: row.end_time,
    note: row.note,
    role_id: row.role_id,
    role_title: row.role_id ? row.role_title : null,
    organization: row.role_id ? row.organization : null,
  };
}

const FROM = `FROM schedule_events e
  LEFT JOIN work_history w ON w.id = e.role_id AND w.occupant_id = e.occupant_id`;

export function listEvents(db: DatabaseSync, occupantId: string): EventRow[] {
  const rows = db
    .prepare(`SELECT ${COLUMNS} ${FROM} WHERE e.occupant_id = ? ORDER BY e.first_day, e.start_time, e.created_at, e.id`)
    .all(occupantId) as JoinedEvent[];
  return rows.map(mapEvent);
}

function readEvent(db: DatabaseSync, occupantId: string, id: string): EventRow {
  const row = db.prepare(`SELECT ${COLUMNS} ${FROM} WHERE e.id = ? AND e.occupant_id = ?`).get(id, occupantId) as
    | JoinedEvent
    | undefined;
  if (!row) throw new CareerManagementStoreError("not-found");
  return mapEvent(row);
}

function prepared(db: DatabaseSync, occupantId: string, input: Record<string, unknown>): PreparedEvent {
  const read = prepareEvent(input);
  if (!read.ok) throw new CareerManagementStoreError(read.error);
  if (read.value.roleId) {
    const role = db.prepare("SELECT id FROM work_history WHERE id = ? AND occupant_id = ?").get(read.value.roleId, occupantId);
    if (!role) throw new CareerManagementStoreError("event-job-missing");
  }
  return read.value;
}

export function addEvent(db: DatabaseSync, occupantId: string, input: Record<string, unknown>): EventRow {
  const event = prepared(db, occupantId, input);
  const id = randomUUID();
  db.prepare(
    `INSERT INTO schedule_events (id, occupant_id, title, first_day, last_day, start_time, end_time, role_id, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, occupantId, event.title, event.first, event.last, event.start, event.end, event.roleId, event.note, new Date().toISOString());
  return readEvent(db, occupantId, id);
}

export function changeEvent(db: DatabaseSync, occupantId: string, id: string, input: Record<string, unknown>): EventRow {
  readEvent(db, occupantId, id);
  const event = prepared(db, occupantId, input);
  db.prepare(
    `UPDATE schedule_events SET title = ?, first_day = ?, last_day = ?, start_time = ?, end_time = ?, role_id = ?, note = ?
     WHERE id = ? AND occupant_id = ?`,
  ).run(event.title, event.first, event.last, event.start, event.end, event.roleId, event.note, id, occupantId);
  return readEvent(db, occupantId, id);
}

export function removeEvent(db: DatabaseSync, occupantId: string, id: string): void {
  const { changes } = db.prepare("DELETE FROM schedule_events WHERE id = ? AND occupant_id = ?").run(id, occupantId);
  if (changes === 0) throw new CareerManagementStoreError("not-found");
}
