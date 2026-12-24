import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { localDay } from "../core/home-schedule";
import {
  openRepeatDays,
  openRepeatTopUp,
  prepareRepeat,
  prepareShift,
  restoredOccurrence,
  type ShiftOccurrence,
} from "../core/role-shifts";
import { normalizeWorkMapDetails, type WorkMapRoleDetails } from "../core/work-map";
import { CareerManagementStoreError } from "./career-management";

type JsonObject = Record<string, unknown>;

type StoredShift = {
  id: string;
  role_id: string;
  day: string;
  start_time: string;
  end_time: string;
  name: string;
  note: string;
  series_id: string | null;
};

export type ShiftRow = {
  id: string;
  role_id: string;
  day: string;
  start: string;
  end: string;
  name: string;
  note: string;
  series_id: string | null;
  role_title: string;
  organization: string;
  role_current: boolean;
  series_size: number;
  /** Part of a repeat with no end date, so later weeks are still to come. */
  repeat_open: boolean;
};

export type ShiftRole = {
  id: string;
  title: string;
  organization: string;
  current: boolean;
  namedShifts: Array<{ id: string; name: string; start: string; end: string }>;
};

const SHIFT_COLUMNS = `s.id, s.role_id, s.day, s.start_time, s.end_time, s.name, s.note, s.series_id,
  w.title AS role_title, w.company AS organization, w.is_current AS role_current,
  CASE WHEN s.series_id IS NULL THEN 1 ELSE
    (SELECT COUNT(*) FROM role_shifts x WHERE x.occupant_id = s.occupant_id AND x.series_id = s.series_id)
  END AS series_size,
  EXISTS (SELECT 1 FROM role_shift_repeats r WHERE r.occupant_id = s.occupant_id AND r.series_id = s.series_id) AS repeat_open`;

type JoinedShift = StoredShift & {
  role_title: string;
  organization: string;
  role_current: number;
  series_size: number;
  repeat_open: number;
};

function mapShift(row: JoinedShift): ShiftRow {
  return {
    id: row.id,
    role_id: row.role_id,
    day: row.day,
    start: row.start_time,
    end: row.end_time,
    name: row.name,
    note: row.note,
    series_id: row.series_id,
    role_title: row.role_title,
    organization: row.organization,
    role_current: Boolean(row.role_current),
    series_size: Number(row.series_size),
    repeat_open: Boolean(row.repeat_open),
  };
}

function readShift(db: DatabaseSync, occupantId: string, id: string): ShiftRow {
  const row = db
    .prepare(
      `SELECT ${SHIFT_COLUMNS}
         FROM role_shifts s JOIN work_history w ON w.id = s.role_id AND w.occupant_id = s.occupant_id
        WHERE s.id = ? AND s.occupant_id = ?`,
    )
    .get(id, occupantId) as JoinedShift | undefined;
  if (!row) throw new CareerManagementStoreError("not-found");
  return mapShift(row);
}

function namedShifts(db: DatabaseSync, occupantId: string, roleId: string) {
  const row = db
    .prepare(
      `SELECT details_json FROM work_history_details
       WHERE work_history_id = ? AND occupant_id = ?`,
    )
    .get(roleId, occupantId) as { details_json: string } | undefined;
  if (!row) return [];
  return normalizeWorkMapDetails(JSON.parse(row.details_json) as Partial<WorkMapRoleDetails>).shifts.map(
    (shift) => ({ id: shift.id, name: shift.name, start: shift.start, end: shift.end }),
  );
}

/**
 * Keeps each repeat with no end date a year ahead: adds the weeks past the last day it was
 * filled to, with the repeat's own times, name, and note, not those of a week changed on its
 * own. A week whose day already holds that week (a shift of the repeat that still says what the
 * repeat says, say from a backup that ran past its filled-to day) isn't added again; a changed
 * week moved there by hand doesn't stand in for it. A repeat on a role that has ended stops filling.
 */
function fillOpenRepeats(db: DatabaseSync, occupantId: string): void {
  const today = localDay(new Date());
  const open = db
    .prepare(
      `SELECT r.series_id, r.role_id, r.through, r.start_time, r.end_time, r.name, r.note
         FROM role_shift_repeats r JOIN work_history w ON w.id = r.role_id AND w.occupant_id = r.occupant_id
        WHERE r.occupant_id = ? AND w.is_current = 1`,
    )
    .all(occupantId) as Array<{ series_id: string; role_id: string; through: string; start_time: string; end_time: string; name: string; note: string }>;
  for (const series of open) {
    const days = openRepeatTopUp(series.through, today);
    if (days.length === 0) continue;
    const through = days[days.length - 1];
    const now = new Date().toISOString();
    db.exec("BEGIN");
    try {
      const insert = db.prepare(
        `INSERT INTO role_shifts
           (id, occupant_id, role_id, day, start_time, end_time, name, note, series_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const kept = db.prepare(
        `SELECT 1 FROM role_shifts
          WHERE occupant_id = ? AND series_id = ? AND day = ?
            AND role_id = ? AND start_time = ? AND end_time = ? AND name = ? AND note = ?`,
      );
      for (const day of days) {
        if (kept.get(occupantId, series.series_id, day, series.role_id, series.start_time, series.end_time, series.name, series.note)) continue;
        insert.run(randomUUID(), occupantId, series.role_id, day, series.start_time, series.end_time, series.name, series.note, series.series_id, now);
      }
      db.prepare("UPDATE role_shift_repeats SET through = ? WHERE occupant_id = ? AND series_id = ?").run(through, occupantId, series.series_id);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

/**
 * A repeat coming back from a backup. Its filled-to day never moves back past the one here, so
 * weeks it already filled aren't added again. Only the stored filled-to days count: a week kept
 * past them was moved there by hand, and the repeat goes on from its own day of the week.
 */
export function restoredRepeat<Row extends Record<string, unknown>>(db: DatabaseSync, occupantId: string, row: Row): Row {
  const seriesId = row.series_id;
  if (typeof seriesId !== "string" || typeof row.through !== "string") return row;
  const here = db
    .prepare("SELECT through FROM role_shift_repeats WHERE occupant_id = ? AND series_id = ?")
    .get(occupantId, seriesId) as { through: string | null } | undefined;
  const through = [row.through, here?.through]
    .filter((day): day is string => typeof day === "string")
    .reduce((latest, day) => (day > latest ? day : latest));
  return { ...row, through };
}

/**
 * A repeat's week coming back from a backup. A week the repeat already has here on that day, under
 * another id, is the same occurrence; restoredOccurrence decides which copy stays. A week whose id
 * the backup itself holds is never such a copy: two weeks of one repeat can share a day when one was
 * moved there. Returns whether the backup's week should be added.
 */
export function restoredShift(
  db: DatabaseSync,
  occupantId: string,
  row: Record<string, unknown>,
  backupRepeats: ReadonlyArray<unknown>,
  backupShiftIds: ReadonlySet<unknown>,
): boolean {
  const { id, series_id: seriesId, day } = row;
  if (typeof id !== "string" || typeof seriesId !== "string" || typeof day !== "string") return true;
  const sameDay = db
    .prepare(
      `SELECT id, role_id, start_time, end_time, name, note FROM role_shifts
        WHERE occupant_id = ? AND series_id = ? AND day = ? AND id <> ?`,
    )
    .all(occupantId, seriesId, day, id) as Array<ShiftOccurrence & { id: string }>;
  const here = sameDay.filter((week) => !backupShiftIds.has(week.id));
  if (here.length === 0) return true;
  const repeat =
    (backupRepeats.find(
      (r) => typeof r === "object" && r !== null && (r as Record<string, unknown>).series_id === seriesId,
    ) as ShiftOccurrence | undefined) ??
    (db
      .prepare("SELECT role_id, start_time, end_time, name, note FROM role_shift_repeats WHERE occupant_id = ? AND series_id = ?")
      .get(occupantId, seriesId) as ShiftOccurrence | undefined);
  const decided = restoredOccurrence(row as ShiftOccurrence, here, repeat);
  const drop = db.prepare("DELETE FROM role_shifts WHERE id = ? AND occupant_id = ?");
  for (const dropId of decided.drop) drop.run(dropId, occupantId);
  return decided.add;
}

/** An open repeat with no week left on its role has nothing to stop it from, so it ends. */
function endEmptyRepeat(db: DatabaseSync, occupantId: string, seriesId: string | null): void {
  if (!seriesId) return;
  db.prepare(
    `DELETE FROM role_shift_repeats
      WHERE occupant_id = ? AND series_id = ?
        AND NOT EXISTS (
          SELECT 1 FROM role_shifts s
           WHERE s.occupant_id = role_shift_repeats.occupant_id
             AND s.series_id = role_shift_repeats.series_id
             AND s.role_id = role_shift_repeats.role_id
        )`,
  ).run(occupantId, seriesId);
}

/** Every shift, by day then start, and the roles a shift can be put on. */
export function listShifts(db: DatabaseSync, occupantId: string): { shifts: ShiftRow[]; roles: ShiftRole[] } {
  fillOpenRepeats(db, occupantId);
  const shifts = (
    db
      .prepare(
        `SELECT ${SHIFT_COLUMNS}
           FROM role_shifts s JOIN work_history w ON w.id = s.role_id AND w.occupant_id = s.occupant_id
          WHERE s.occupant_id = ?
          ORDER BY s.day, s.start_time, s.id`,
      )
      .all(occupantId) as JoinedShift[]
  ).map(mapShift);
  const roles = (
    db
      .prepare(
        `SELECT id, title, company, is_current FROM work_history
          WHERE occupant_id = ?
            AND (is_current = 1 OR id IN (SELECT role_id FROM role_shifts WHERE occupant_id = ?))
          ORDER BY title, id`,
      )
      .all(occupantId, occupantId) as Array<{ id: string; title: string; company: string; is_current: number }>
  ).map((role) => ({
    id: role.id,
    title: role.title,
    organization: role.company,
    current: Boolean(role.is_current),
    namedShifts: namedShifts(db, occupantId, role.id),
  }));
  return { shifts, roles };
}

function ownedRole(db: DatabaseSync, occupantId: string, roleId: string) {
  const role = db
    .prepare("SELECT id, is_current FROM work_history WHERE id = ? AND occupant_id = ?")
    .get(roleId, occupantId) as { id: string; is_current: number } | undefined;
  if (!role) throw new CareerManagementStoreError("not-found");
  return role;
}

/** Adds a shift to a current role, and its weekly repeats as one series, in one transaction. */
export function addShifts(db: DatabaseSync, occupantId: string, roleId: string, input: JsonObject): ShiftRow[] {
  const role = ownedRole(db, occupantId, roleId);
  if (!role.is_current) throw new CareerManagementStoreError("role-not-current");
  const prepared = prepareShift(input);
  if (!prepared.ok) throw new CareerManagementStoreError(prepared.error);
  // No end date: a year of weeks now, and more as time passes (see fillOpenRepeats).
  const openEnded = input.repeatOpen === true;
  const repeat = openEnded
    ? ({ ok: true, days: openRepeatDays(prepared.value.day, localDay(new Date())) } as const)
    : prepareRepeat(prepared.value.day, input.repeatUntil);
  if (!repeat.ok) throw new CareerManagementStoreError(repeat.error);
  if (repeat.days.length === 0) throw new CareerManagementStoreError("shift-repeat-invalid");
  const seriesId = repeat.days.length > 1 || openEnded ? randomUUID() : null;
  const through = openEnded ? repeat.days[repeat.days.length - 1] : null;
  const now = new Date().toISOString();
  const ids: string[] = [];
  db.exec("BEGIN");
  try {
    const insert = db.prepare(
      `INSERT INTO role_shifts
         (id, occupant_id, role_id, day, start_time, end_time, name, note, series_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const day of repeat.days) {
      const id = randomUUID();
      ids.push(id);
      insert.run(id, occupantId, roleId, day, prepared.value.start, prepared.value.end, prepared.value.name, prepared.value.note, seriesId, now);
    }
    if (openEnded) {
      db.prepare(
        `INSERT INTO role_shift_repeats
           (series_id, occupant_id, role_id, start_time, end_time, name, note, through, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(seriesId, occupantId, roleId, prepared.value.start, prepared.value.end, prepared.value.name, prepared.value.note, through, now);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return ids.map((id) => readShift(db, occupantId, id));
}

/**
 * Changes one shift. A field left out keeps its value. Moving it to another role leaves its
 * series. A repeat with no end date keeps its own times for the weeks still to come, and ends
 * if the shift moved away was its last one.
 */
export function changeShift(db: DatabaseSync, occupantId: string, shiftId: string, input: JsonObject): ShiftRow {
  const current = readShift(db, occupantId, shiftId);
  const roleId = "roleId" in input ? input.roleId : current.role_id;
  if (typeof roleId !== "string") throw new CareerManagementStoreError("not-found");
  ownedRole(db, occupantId, roleId);
  const prepared = prepareShift({
    day: "day" in input ? input.day : current.day,
    start: "start" in input ? input.start : current.start,
    end: "end" in input ? input.end : current.end,
    name: "name" in input ? input.name : current.name,
    note: "note" in input ? input.note : current.note,
  });
  if (!prepared.ok) throw new CareerManagementStoreError(prepared.error);
  const seriesId = roleId === current.role_id ? current.series_id : null;
  db.prepare(
    `UPDATE role_shifts
        SET role_id = ?, day = ?, start_time = ?, end_time = ?, name = ?, note = ?, series_id = ?
      WHERE id = ? AND occupant_id = ?`,
  ).run(roleId, prepared.value.day, prepared.value.start, prepared.value.end, prepared.value.name, prepared.value.note, seriesId, shiftId, occupantId);
  if (seriesId !== current.series_id) endEmptyRepeat(db, occupantId, current.series_id);
  return readShift(db, occupantId, shiftId);
}

/**
 * Removes one shift, or it and the later shifts of its series. Returns how many went.
 * Removing one week leaves a repeat with no end date going, unless it was the last one left;
 * removing the later ones ends it.
 */
export function removeShift(
  db: DatabaseSync,
  occupantId: string,
  shiftId: string,
  scope: "one" | "following",
): number {
  const current = readShift(db, occupantId, shiftId);
  if (scope === "following" && current.series_id) {
    const result = db
      .prepare("DELETE FROM role_shifts WHERE occupant_id = ? AND series_id = ? AND day >= ?")
      .run(occupantId, current.series_id, current.day);
    // Removing the later ones ends a repeat with no end date.
    db.prepare("DELETE FROM role_shift_repeats WHERE occupant_id = ? AND series_id = ?").run(occupantId, current.series_id);
    return Number(result.changes);
  }
  db.prepare("DELETE FROM role_shifts WHERE id = ? AND occupant_id = ?").run(shiftId, occupantId);
  endEmptyRepeat(db, occupantId, current.series_id);
  return 1;
}
