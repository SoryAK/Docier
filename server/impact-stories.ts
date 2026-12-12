import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { cleanStory, prepareStory, type AchievementStory, type StorySide } from "../core/impact-story";
import { readRoleAchievements, type RoleAchievement } from "../core/role-achievements";
import { readRoleFields, recordFieldsEdit } from "./role-edits";
import { WorkMapStoreError } from "./work-map";

type JsonObject = Record<string, unknown>;

function readItems(db: DatabaseSync, occupantId: string, roleId: string): RoleAchievement[] {
  const row = db
    .prepare("SELECT achievements_json FROM work_history WHERE id = ? AND occupant_id = ?")
    .get(roleId, occupantId) as { achievements_json: string } | undefined;
  if (!row) throw new WorkMapStoreError("role-missing");
  return readRoleAchievements(row.achievements_json, randomUUID).items;
}

function writeItems(db: DatabaseSync, occupantId: string, roleId: string, items: RoleAchievement[]) {
  db.prepare("UPDATE work_history SET achievements_json = ? WHERE id = ? AND occupant_id = ?").run(JSON.stringify(items), roleId, occupantId);
}

function findItem(items: RoleAchievement[], achievementId: string): number {
  const index = items.findIndex((item) => item.id === achievementId);
  if (index < 0) throw new WorkMapStoreError("achievement-missing");
  return index;
}

/** Runs the steps together, so a story never lands half-saved or half-featured. */
function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Writes or changes the story on one achievement; the same fields do both. */
export function saveAchievementStory(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  achievementId: string,
  input: JsonObject,
): AchievementStory {
  const items = readItems(db, occupantId, roleId);
  const index = findItem(items, achievementId);
  const prepared = prepareStory(input);
  if (!prepared.ok) throw new WorkMapStoreError(prepared.error);

  const roleIds = new Set((db.prepare("SELECT id FROM work_history WHERE occupant_id = ?").all(occupantId) as Array<{ id: string }>).map((row) => row.id));
  const mediaIds = new Set(
    (db.prepare("SELECT id FROM work_history_media WHERE work_history_id = ? AND occupant_id = ?").all(roleId, occupantId) as Array<{ id: string }>).map(
      (row) => row.id,
    ),
  );
  const current = items[index]!;
  // The owner's save is not the check: what was answered stays, and a line that was flagged is theirs again.
  const story = cleanStory({ ...prepared.value, check: current.story?.check ?? null }, roleIds, mediaIds, roleId);

  return inTransaction(db, () => {
    const beforeFields = readRoleFields(db, occupantId, roleId)!;
    items[index] = { ...current, story };
    writeItems(db, occupantId, roleId, items);
    recordFieldsEdit(db, occupantId, roleId, beforeFields, readRoleFields(db, occupantId, roleId)!);
    if (story.featured) unfeatureOthers(db, occupantId, roleId, achievementId);
    return story;
  });
}

/** Only one story is featured in a career: the last one saved as featured wins. */
function unfeatureOthers(db: DatabaseSync, occupantId: string, keepRoleId: string, keepAchievementId: string) {
  const rows = db.prepare("SELECT id FROM work_history WHERE occupant_id = ?").all(occupantId) as Array<{ id: string }>;
  for (const { id } of rows) {
    const items = readItems(db, occupantId, id);
    let changed = false;
    const next = items.map((item) => {
      if (!item.story?.featured || (id === keepRoleId && item.id === keepAchievementId)) return item;
      changed = true;
      return { ...item, story: { ...item.story, featured: false } };
    });
    if (changed) writeItems(db, occupantId, id, next);
  }
}

/** Takes the story off an achievement; its sources stay pinned, without a side. */
export function removeAchievementStory(db: DatabaseSync, occupantId: string, roleId: string, achievementId: string): void {
  const items = readItems(db, occupantId, roleId);
  const index = findItem(items, achievementId);
  const current = items[index]!;
  inTransaction(db, () => {
    const beforeFields = readRoleFields(db, occupantId, roleId)!;
    const { story: _gone, ...rest } = current;
    items[index] = rest;
    writeItems(db, occupantId, roleId, items);
    recordFieldsEdit(db, occupantId, roleId, beforeFields, readRoleFields(db, occupantId, roleId)!);
    const rows = db
      .prepare("SELECT id, pin_json FROM work_history_linked_evidence WHERE work_history_id = ? AND occupant_id = ?")
      .all(roleId, occupantId) as Array<{ id: string; pin_json: string }>;
    const save = db.prepare("UPDATE work_history_linked_evidence SET pin_json = ? WHERE id = ? AND occupant_id = ?");
    for (const row of rows) {
      const pin = parsePin(row.pin_json);
      if (!pin || pin.kind !== "achievement" || !("side" in pin)) continue;
      const here = pin.id ? pin.id === achievementId : pin.statement === current.statement;
      if (!here) continue;
      const { side: _side, ...unsided } = pin;
      save.run(JSON.stringify(unsided), row.id, occupantId);
    }
  });
}

function parsePin(value: string): (JsonObject & { kind?: string; id?: string; statement?: string }) | null {
  try {
    const pin = JSON.parse(value) as unknown;
    return pin && typeof pin === "object" && !Array.isArray(pin) ? (pin as JsonObject) : null;
  } catch {
    return null;
  }
}

/** Marks which part of the story a pinned source backs. */
export function setStorySourceSide(db: DatabaseSync, occupantId: string, roleId: string, evidenceId: string, side: StorySide): void {
  if (side !== "problem" && side !== "response") throw new WorkMapStoreError("story-invalid");
  readItems(db, occupantId, roleId);
  const row = db
    .prepare("SELECT pin_json FROM work_history_linked_evidence WHERE id = ? AND work_history_id = ? AND occupant_id = ?")
    .get(evidenceId, roleId, occupantId) as { pin_json: string } | undefined;
  if (!row) throw new WorkMapStoreError("linked-evidence-missing");
  const pin = parsePin(row.pin_json);
  if (!pin || pin.kind !== "achievement") throw new WorkMapStoreError("pin-missing");
  db.prepare("UPDATE work_history_linked_evidence SET pin_json = ? WHERE id = ? AND occupant_id = ?").run(
    JSON.stringify({ ...pin, side }),
    evidenceId,
    occupantId,
  );
}
