import { readStory, type AchievementStory } from "./impact-story";

/**
 * What an achievement is linked to on its role: people worked with (their link
 * ids), events and milestones (moment ids), places (location ids), and skills
 * or tools it shows (short text).
 */
export type AchievementLinks = { people: string[]; moments: string[]; places: string[]; skills: string[] };

/** One achievement on a role. `date` is the month it happened (YYYY-MM), when set. */
export type RoleAchievement = { id: string; statement: string; title?: string; date?: string; links?: AchievementLinks; story?: AchievementStory };

const TITLE_MAX = 80;

/** A short title for an achievement; "" clears it. Its statement is the description. */
export function prepareAchievementTitle(value: unknown): { ok: true; value: string } | { ok: false; error: "title-too-long" } {
  const title = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return title.length > TITLE_MAX ? { ok: false, error: "title-too-long" } : { ok: true, value: title };
}

const SKILL_MAX = 60;
const LINKS_MAX = 50;

function idList(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  return [...new Set(value.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim()))].slice(0, LINKS_MAX);
}

function skillList(value: unknown, strict: boolean): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const skill = item.trim().replace(/\s+/g, " ");
    if (!skill) continue;
    if (skill.length > SKILL_MAX) {
      if (strict) return null;
      continue;
    }
    if (!out.some((kept) => kept.toLowerCase() === skill.toLowerCase())) out.push(skill);
  }
  return out.slice(0, LINKS_MAX);
}

const NO_LINKS: AchievementLinks = { people: [], moments: [], places: [], skills: [] };

/** An achievement's links, keeping only people, moments, and places still on the role. */
export function liveAchievementLinks(
  links: AchievementLinks | undefined,
  onRole: { people: readonly string[]; moments: readonly string[]; places: readonly string[] },
): AchievementLinks {
  if (!links) return { ...NO_LINKS };
  return {
    people: links.people.filter((id) => onRole.people.includes(id)),
    moments: links.moments.filter((id) => onRole.moments.includes(id)),
    places: links.places.filter((id) => onRole.places.includes(id)),
    skills: [...links.skills],
  };
}

/** The links for an achievement, as sent to change them. */
export function prepareAchievementLinks(value: unknown): { ok: true; value: AchievementLinks } | { ok: false; error: "links-invalid" } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: "links-invalid" };
  const record = value as Record<string, unknown>;
  const people = idList(record.people);
  const moments = idList(record.moments);
  const places = idList(record.places);
  const skills = skillList(record.skills, true);
  if (!people || !moments || !places || !skills) return { ok: false, error: "links-invalid" };
  return { ok: true, value: { people, moments, places, skills } };
}

/** Stored links, read leniently: anything that isn't a link is dropped. */
function readLinks(value: unknown): AchievementLinks | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const links = {
    people: idList(Array.isArray(record.people) ? record.people : undefined) ?? [],
    moments: idList(Array.isArray(record.moments) ? record.moments : undefined) ?? [],
    places: idList(Array.isArray(record.places) ? record.places : undefined) ?? [],
    skills: skillList(Array.isArray(record.skills) ? record.skills : undefined, false) ?? [],
  };
  return links.people.length || links.moments.length || links.places.length || links.skills.length ? links : undefined;
}

/** A month an achievement happened, as YYYY-MM; "" clears it. */
export function prepareAchievementDate(value: unknown): { ok: true; value: string } | { ok: false; error: "date-invalid" } {
  if (value === null || value === undefined) return { ok: true, value: "" };
  if (typeof value !== "string") return { ok: false, error: "date-invalid" };
  const raw = value.trim();
  if (!raw) return { ok: true, value: "" };
  const month = readMonth(raw);
  return month ? { ok: true, value: month } : { ok: false, error: "date-invalid" };
}

function readMonth(value: string): string | null {
  const match = value.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/);
  if (!match) return null;
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? `${match[1]}-${match[2]}` : null;
}

/** An achievement is one line: breaks inside its wording become spaces, so an edit made as plain text can't split it. */
function oneLine(value: string): string {
  return value.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

function withDate(item: { id: string; statement: string }, raw: unknown, rawLinks?: unknown, rawTitle?: unknown, rawStory?: unknown): RoleAchievement {
  const date = typeof raw === "string" ? readMonth(raw.trim()) : null;
  const links = readLinks(rawLinks);
  const title = typeof rawTitle === "string" ? rawTitle.trim().replace(/\s+/g, " ").slice(0, TITLE_MAX) : "";
  const story = readStory(rawStory);
  return { ...item, ...(title ? { title } : {}), ...(date ? { date } : {}), ...(links ? { links } : {}), ...(story ? { story } : {}) };
}

export function roleAchievementStatements(value: unknown): string[] {
  return readRoleAchievements(value, () => "").items.map((item) => item.statement);
}

export function readRoleAchievements(
  value: unknown,
  mintId: () => string,
): { items: RoleAchievement[]; changed: boolean } {
  const parsed = typeof value === "string" ? parseJson(value) : value;
  if (!Array.isArray(parsed)) return { items: [], changed: false };
  const items: RoleAchievement[] = [];
  let changed = false;
  for (const entry of parsed) {
    if (typeof entry === "string") {
      const statement = oneLine(entry);
      if (!statement) {
        changed = true;
        continue;
      }
      items.push({ id: mintId(), statement });
      changed = true;
      continue;
    }
    if (!entry || typeof entry !== "object") {
      changed = true;
      continue;
    }
    const record = entry as { id?: unknown; statement?: unknown; title?: unknown; date?: unknown; links?: unknown; story?: unknown };
    const statement = typeof record.statement === "string" ? oneLine(record.statement) : "";
    if (!statement) {
      changed = true;
      continue;
    }
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (!id) {
      items.push(withDate({ id: mintId(), statement }, record.date, record.links, record.title, record.story));
      changed = true;
      continue;
    }
    const item = withDate({ id, statement }, record.date, record.links, record.title, record.story);
    items.push(item);
    if (
      record.id !== id ||
      record.statement !== statement ||
      (record.date ?? undefined) !== item.date ||
      (record.title ?? undefined) !== item.title ||
      JSON.stringify(record.links ?? undefined) !== JSON.stringify(item.links) ||
      JSON.stringify(record.story ?? undefined) !== JSON.stringify(item.story)
    ) {
      changed = true;
    }
  }
  return { items, changed };
}

// An achievement's month follows its id, so rewording or moving it keeps the date.
// Its title, links and story follow it too.
function keepAchievement(from: RoleAchievement, statement: string): RoleAchievement {
  return {
    id: from.id,
    statement,
    ...(from.title ? { title: from.title } : {}),
    ...(from.date ? { date: from.date } : {}),
    ...(from.links ? { links: from.links } : {}),
    ...(from.story ? { story: from.story } : {}),
  };
}

/**
 * Matches lines to the achievements already there: by id when one is given,
 * then by exact wording, then a leftover without a story by position. A story
 * is about one thing that happened, so a line never inherits another line's
 * story by position. A line sent with an empty id was marked new by the owner,
 * so it takes nothing from a line they removed.
 */
function matchAchievements(
  previous: readonly RoleAchievement[],
  lines: ReadonlyArray<{ id?: string; statement: string }>,
  mintId: () => string,
): { result: RoleAchievement[]; unmatched: RoleAchievement[] } {
  const pool = previous.map((item) => ({ item, used: false }));
  const take = (find: (item: RoleAchievement) => boolean) => {
    const found = pool.find((entry) => !entry.used && find(entry.item));
    if (found) found.used = true;
    return found?.item;
  };
  const byId = lines.map((line) => (line.id ? take((item) => item.id === line.id) : undefined));
  const matched = lines.map((line, index) => byId[index] ?? take((item) => item.statement === line.statement));
  const leftover = pool.filter((entry) => !entry.used && !entry.item.story);
  let cursor = 0;
  const result = lines.map((line, index) => {
    const found = matched[index];
    if (found) return keepAchievement(found, line.statement);
    if (line.id !== undefined) return { id: mintId(), statement: line.statement };
    const reuse = leftover[cursor];
    cursor += 1;
    if (reuse) {
      reuse.used = true;
      return keepAchievement(reuse.item, line.statement);
    }
    return { id: mintId(), statement: line.statement };
  });
  return { result, unmatched: pool.filter((entry) => !entry.used).map((entry) => entry.item) };
}

/**
 * Lines from a resume import, matched to the achievements already there. An
 * import can't say a line was removed on purpose, so a line with a story that
 * isn't in the import is kept and flagged for the owner to look at.
 */
export function reconcileRoleAchievements(
  previous: readonly RoleAchievement[],
  lines: readonly string[],
  mintId: () => string,
): RoleAchievement[] {
  const wanted = lines.map(oneLine).filter(Boolean).map((statement) => ({ statement }));
  const { result, unmatched } = matchAchievements(previous, wanted, mintId);
  for (const item of unmatched) {
    if (item.story) result.push({ ...keepAchievement(item, item.statement), story: { ...item.story, unmatched: true } });
  }
  return result;
}

/** One line as the owner sends it to change a role: its id when it was already there. */
export type AchievementEditLine = { id?: string; statement: string };

/**
 * The lines and their ids sent to change a role, or null to leave the lines as
 * they are. Ids sit beside the lines, one each ("" for a new line, kept as "" so the line stays new). An empty
 * list removes every line only when ids are sent with it, so an older caller
 * sending nothing doesn't wipe them.
 */
export function readAchievementEdit(achievements: unknown, achievementIds: unknown): AchievementEditLine[] | null {
  if (!Array.isArray(achievements)) return null;
  const ids = Array.isArray(achievementIds) ? achievementIds : null;
  const lines: AchievementEditLine[] = [];
  achievements.forEach((line, at) => {
    const statement = typeof line === "string" ? oneLine(line) : "";
    if (!statement) return;
    const sent = ids?.[at];
    const id = typeof sent === "string" ? sent.trim() : "";
    lines.push({ ...(ids ? { id } : {}), statement });
  });
  if (lines.length === 0 && !ids) return null;
  return lines;
}

/**
 * The owner's own change to a role's lines. A line keeps its id, and with it
 * its title, month, links and story, however it is reworded; a reworded story
 * asks for its check again because its wording is part of what was checked. A
 * line the owner leaves out is deleted, story included.
 */
export function editRoleAchievements(
  previous: readonly RoleAchievement[],
  lines: readonly AchievementEditLine[],
  mintId: () => string,
): RoleAchievement[] {
  const before = new Map(previous.map((item) => [item.id, item.statement]));
  const wanted = lines.map((line) => ({ ...line, statement: oneLine(line.statement) })).filter((line) => line.statement);
  return matchAchievements(previous, wanted, mintId).result.map((item) => {
    // Rewording a flagged line is the owner taking it back, so the flag goes.
    if (!item.story?.unmatched || before.get(item.id) === item.statement) return item;
    const { unmatched: _flag, ...story } = item.story;
    return { ...item, story };
  });
}

/**
 * The id for each line of a role's achievements edited as plain text, "" for a
 * new or blank line. Unchanged lines keep theirs wherever they moved. Between
 * two unchanged lines, as many changed lines as there were before are the same
 * lines reworded, in order. Anything else is a line removed and a line added,
 * so a story is never handed to a different line by guessing.
 */
export function achievementIdsForLines(
  role: { achievements: readonly string[]; achievementIds?: readonly string[] },
  lines: readonly string[],
): string[] {
  const old = role.achievements
    .map((line, at) => ({ statement: line.trim(), id: role.achievementIds?.[at] ?? "" }))
    .filter((item) => item.statement && item.id);
  const fresh = lines.map((line, at) => ({ statement: line.trim(), at })).filter((item) => item.statement);
  const ids = lines.map(() => "");
  // The longest run of lines left as they were, in order.
  const table = Array.from({ length: old.length + 1 }, () => new Array<number>(fresh.length + 1).fill(0));
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = fresh.length - 1; j >= 0; j--) {
      table[i]![j] =
        old[i]!.statement === fresh[j]!.statement ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  const usedOld = new Set<number>();
  const usedNew = new Set<number>();
  const anchors: Array<[number, number]> = [];
  for (let i = 0, j = 0; i < old.length && j < fresh.length; ) {
    if (old[i]!.statement === fresh[j]!.statement) {
      anchors.push([i, j]);
      i += 1;
      j += 1;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) i += 1;
    else j += 1;
  }
  for (const [i, j] of anchors) {
    ids[fresh[j]!.at] = old[i]!.id;
    usedOld.add(i);
    usedNew.add(j);
  }
  // A line that only moved still has its wording somewhere else in the old list.
  fresh.forEach((line, j) => {
    if (usedNew.has(j)) return;
    const i = old.findIndex((item, at) => !usedOld.has(at) && item.statement === line.statement);
    if (i < 0) return;
    ids[line.at] = old[i]!.id;
    usedOld.add(i);
    usedNew.add(j);
  });
  const edges: Array<[number, number]> = [[-1, -1], ...anchors, [old.length, fresh.length]];
  for (let k = 0; k + 1 < edges.length; k++) {
    const oldGap = range(edges[k]![0] + 1, edges[k + 1]![0]).filter((i) => !usedOld.has(i));
    const newGap = range(edges[k]![1] + 1, edges[k + 1]![1]).filter((j) => !usedNew.has(j));
    if (oldGap.length === 0 || oldGap.length !== newGap.length) continue;
    oldGap.forEach((i, n) => {
      ids[fresh[newGap[n]!]!.at] = old[i]!.id;
    });
  }
  return ids;
}

function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from) }, (_, n) => from + n);
}

export function achievementStatement(
  achievements: readonly string[],
  achievementIds: readonly string[] | undefined,
  achievementId: string,
): string | null {
  const index = achievementIds?.indexOf(achievementId) ?? -1;
  if (index < 0) return null;
  const statement = achievements[index]?.trim() ?? "";
  return statement || null;
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
