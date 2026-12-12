import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { cleanStory, prepareStory, storyState, type AchievementStory, type StorySide } from "../core/impact-story";
import { readRoleAchievements, type RoleAchievement } from "../core/role-achievements";
import { readRoleFields, recordFieldsEdit } from "./role-edits";
import { storyHashFor } from "../core/work-map";
import { persistAuditEvent } from "./change-sets";
import { readWorkMap, WorkMapStoreError } from "./work-map";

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

/** A ready story that is waiting for the owner's answer before it can go on the page. */
export type StoryToCheck = { roleId: string; achievementId: string; title: string; statement: string; hash: string };

/**
 * Ready stories whose check is missing or was given for an older version.
 * Hashes come from the same read the page is built from, so what is asked about
 * is what the snapshot compares. Stories that can't show on this page (the
 * section is off, or it is anonymous or private) aren't asked about.
 */
export function storiesToCheck(db: DatabaseSync, occupantId: string): StoryToCheck[] {
  const { roles, settings } = readWorkMap(db, occupantId);
  const sections = new Set(settings.sections);
  // A private page publishes nothing, so there is nothing to ask about yet.
  if (settings.visibility === "private" || settings.visibility === "anonymous") return [];
  if (!sections.has("history") || !sections.has("stories")) return [];
  const asked: StoryToCheck[] = [];
  for (const role of roles) {
    (role.achievementStories ?? []).forEach((story, index) => {
      const achievementId = role.achievementIds?.[index];
      if (!story || !achievementId) return;
      const hash = storyHashFor(role, achievementId);
      // Only a ready story with no answer for this exact version is asked about.
      if (storyState(story, hash) !== "unchecked") return;
      asked.push({ roleId: role.id, achievementId, title: role.achievementTitles?.[index] ?? "", statement: role.achievements[index] ?? "", hash });
    });
  }
  return asked;
}

/** Records the owner's answer for one version of a story. It is not an edit to the story, so Undo leaves it alone. */
export function decideStoryCheck(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  achievementId: string,
  input: { hash: string; decision: "confirmed" | "left-off" },
): void {
  if (input.decision !== "confirmed" && input.decision !== "left-off") throw new WorkMapStoreError("story-invalid");
  const items = readItems(db, occupantId, roleId);
  const index = findItem(items, achievementId);
  const story = items[index]!.story;
  if (!story) throw new WorkMapStoreError("story-missing");
  const role = readWorkMap(db, occupantId).roles.find((item) => item.id === roleId);
  if (!role || typeof input.hash !== "string" || input.hash !== storyHashFor(role, achievementId)) throw new WorkMapStoreError("hash-stale");
  const at = new Date().toISOString();
  inTransaction(db, () => {
    items[index] = { ...items[index]!, story: { ...story, check: { hash: input.hash, decision: input.decision, at } } };
    writeItems(db, occupantId, roleId, items);
    persistAuditEvent(db, {
      id: randomUUID(),
      occupantId,
      eventType: "story-check-decided",
      entityType: "achievement-story",
      entityId: achievementId,
      changeSetId: null,
      approvalId: null,
      detail: { roleId, achievementId, hash: input.hash, decision: input.decision },
      occurredAt: at,
    });
  });
}

/** "Turn it back on": forgets the answer, so the next publish asks again. */
export function clearStoryCheck(db: DatabaseSync, occupantId: string, roleId: string, achievementId: string): void {
  const items = readItems(db, occupantId, roleId);
  const index = findItem(items, achievementId);
  const story = items[index]!.story;
  if (!story) throw new WorkMapStoreError("story-missing");
  items[index] = { ...items[index]!, story: { ...story, check: null } };
  writeItems(db, occupantId, roleId, items);
}
