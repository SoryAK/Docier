import { stripJsonFence } from "./resume-extract";
import type { WorkMapRole } from "./work-map";

/** One figure that backs a story, such as "40%" with the words "faster orders". */
export type StoryNumber = { value: string; label: string };

/** A photo on a story, from the media already uploaded; it shows the problem or the result. */
export type StoryPhoto = { mediaId: string; when: "before" | "after"; caption: string };

/** The answer to "is this story still true?" and the hash of what it was given on. */
export type StoryCheck = { hash: string; decision: "confirmed" | "left-off"; at: string };

/** An achievement told as a problem, what I did, and the result. */
export type AchievementStory = {
  problem: string;
  action: string;
  result: string;
  numbers: StoryNumber[];
  photos: StoryPhoto[];
  /** Other roles this story also belongs on (never the role it lives on). */
  alsoOn: string[];
  featured: boolean;
  unmatched?: boolean;
  check: StoryCheck | null;
};

/** What the owner vouches for when they confirm a story, worded the same wherever the check is asked. */
export const STORY_CHECKS = [
  "Nothing here is under an NDA or confidential to an employer.",
  "No one can be identified without their consent, children especially.",
  "The sources are public.",
] as const;

/** Which part of the story a source backs: the problem, or what I did about it. */
export type StorySide = "problem" | "response";

/** How long a story may be; the editor's boxes use the same limits, so a save never fails on length. */
export const STORY_LIMITS = { part: 4000, numbers: 12, photos: 12, numberValue: 60, numberLabel: 120, caption: 300 } as const;

const PART_MAX = STORY_LIMITS.part;
const NUMBERS_MAX = STORY_LIMITS.numbers;
const PHOTOS_MAX = STORY_LIMITS.photos;
const NUMBER_VALUE_MAX = STORY_LIMITS.numberValue;
const NUMBER_LABEL_MAX = STORY_LIMITS.numberLabel;
const CAPTION_MAX = STORY_LIMITS.caption;
const ALSO_ON_MAX = 50;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function list(value: unknown): unknown[] | null {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : null;
}

function ids(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const clean = value.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim());
  return [...new Set(clean)].slice(0, ALSO_ON_MAX);
}

/**
 * A story as sent to save it. `check` and `unmatched` are never taken from the
 * sender: the caller keeps the ones already stored.
 */
export function prepareStory(
  value: unknown,
): { ok: true; value: AchievementStory } | { ok: false; error: "story-invalid" | "story-too-long" } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: "story-invalid" };
  const record = value as Record<string, unknown>;
  const parts = [record.problem, record.action, record.result];
  if (parts.some((part) => part !== undefined && typeof part !== "string")) return { ok: false, error: "story-invalid" };
  const [problem, action, result] = parts.map(text);
  const rawNumbers = list(record.numbers);
  const rawPhotos = list(record.photos);
  if (!rawNumbers || !rawPhotos) return { ok: false, error: "story-invalid" };
  if (record.featured !== undefined && typeof record.featured !== "boolean") return { ok: false, error: "story-invalid" };
  if (record.alsoOn !== undefined && !Array.isArray(record.alsoOn)) return { ok: false, error: "story-invalid" };

  const numbers: StoryNumber[] = [];
  for (const item of rawNumbers) {
    if (!item || typeof item !== "object") return { ok: false, error: "story-invalid" };
    const number = item as Record<string, unknown>;
    const figure = text(number.value);
    const label = text(number.label);
    if (!figure) continue;
    if (figure.length > NUMBER_VALUE_MAX || label.length > NUMBER_LABEL_MAX) return { ok: false, error: "story-too-long" };
    numbers.push({ value: figure, label });
  }

  const photos: StoryPhoto[] = [];
  for (const item of rawPhotos) {
    if (!item || typeof item !== "object") return { ok: false, error: "story-invalid" };
    const photo = item as Record<string, unknown>;
    const mediaId = text(photo.mediaId);
    if (!mediaId || (photo.when !== "before" && photo.when !== "after")) return { ok: false, error: "story-invalid" };
    const caption = text(photo.caption);
    if (caption.length > CAPTION_MAX) return { ok: false, error: "story-too-long" };
    photos.push({ mediaId, when: photo.when, caption });
  }

  if ([problem, action, result].some((part) => part.length > PART_MAX) || numbers.length > NUMBERS_MAX || photos.length > PHOTOS_MAX) {
    return { ok: false, error: "story-too-long" };
  }
  return {
    ok: true,
    // Sorted, so ticking a job off and on again leaves the story, and its check, as it was.
    value: { problem, action, result, numbers, photos, alsoOn: ids(record.alsoOn).sort(), featured: record.featured === true, check: null },
  };
}

/** Stored story JSON, read leniently: anything that doesn't fit is dropped, and it never throws. */
export function readStory(value: unknown): AchievementStory | null {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const numbers: StoryNumber[] = [];
  for (const item of Array.isArray(record.numbers) ? record.numbers : []) {
    if (!item || typeof item !== "object") continue;
    const number = item as Record<string, unknown>;
    const figure = text(number.value);
    if (figure) numbers.push({ value: figure, label: text(number.label) });
  }
  const photos: StoryPhoto[] = [];
  for (const item of Array.isArray(record.photos) ? record.photos : []) {
    if (!item || typeof item !== "object") continue;
    const photo = item as Record<string, unknown>;
    const mediaId = text(photo.mediaId);
    if (mediaId && (photo.when === "before" || photo.when === "after")) photos.push({ mediaId, when: photo.when, caption: text(photo.caption) });
  }
  const check = record.check as Record<string, unknown> | null | undefined;
  const validCheck =
    check &&
    typeof check === "object" &&
    typeof check.hash === "string" &&
    (check.decision === "confirmed" || check.decision === "left-off") &&
    typeof check.at === "string";
  return {
    problem: text(record.problem),
    action: text(record.action),
    result: text(record.result),
    numbers,
    photos,
    alsoOn: ids(record.alsoOn),
    featured: record.featured === true,
    ...(record.unmatched === true ? { unmatched: true } : {}),
    check: validCheck ? { hash: check.hash as string, decision: check.decision as StoryCheck["decision"], at: check.at as string } : null,
  };
}

/** A story can be shown once the problem, what I did and the result are all written. */
export function storyReady(story: AchievementStory): boolean {
  return [story.problem, story.action, story.result].every((part) => part.trim() !== "");
}

/** The side a source backs; a pin that never said is taken as my own part. */
export function storySide(pin: { side?: unknown } | null | undefined): StorySide {
  return pin?.side === "problem" ? "problem" : "response";
}

/**
 * Where a story stands in Career History: none yet, a draft, ready but not
 * checked for this version, confirmed for it, or left off for it. An answer
 * given for an older version counts for nothing.
 */
export type StoryState = "none" | "draft" | "unchecked" | "ready" | "left-off";

export function storyState(story: AchievementStory | null | undefined, currentHash: string): StoryState {
  if (!story) return "none";
  if (!storyReady(story)) return "draft";
  if (!story.check || story.check.hash !== currentHash) return "unchecked";
  return story.check.decision === "confirmed" ? "ready" : "left-off";
}

/**
 * The sources pinned to one achievement, split by the side they back.
 * `moved` holds sides changed in the editor and not saved yet.
 */
export function storySourceGroups<T extends { id: string; pin: { kind: string; id?: string; side?: unknown } | null }>(
  items: readonly T[],
  achievementId: string,
  moved: Readonly<Record<string, StorySide>> = {},
): { problem: T[]; response: T[] } {
  const groups: { problem: T[]; response: T[] } = { problem: [], response: [] };
  for (const item of items) {
    if (item.pin?.kind !== "achievement" || item.pin.id !== achievementId) continue;
    groups[moved[item.id] ?? storySide(item.pin)].push(item);
  }
  return groups;
}

/** A story without the jobs and photos that have since been removed. */
export function cleanStory(
  story: AchievementStory,
  roleIds: ReadonlySet<string>,
  mediaIds: ReadonlySet<string>,
  homeRoleId: string,
): AchievementStory {
  return {
    ...story,
    alsoOn: story.alsoOn.filter((id) => id !== homeRoleId && roleIds.has(id)),
    photos: story.photos.filter((photo) => mediaIds.has(photo.mediaId)),
  };
}

/** Small and deterministic on purpose: core/ runs in the browser, so no Node crypto. */
function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * What the owner last vouched for, as a string. It covers the achievement and
 * everything shown with it, so a change asks again; featuring and the answer
 * itself are left out, as they are not part of what is told.
 */
export function storyHash(input: {
  title: string;
  statement: string;
  date: string;
  story: AchievementStory;
  photosPublic: Record<string, boolean>;
  sources: Array<{ title: string; outlet: string; publishedOn: string; quote: string; side: StorySide }>;
}): string {
  const { story } = input;
  // Fixed key order, so the same story always gives the same text.
  const canonical = JSON.stringify([
    input.title,
    input.statement,
    input.date,
    story.problem,
    story.action,
    story.result,
    story.numbers.map((number) => [number.value, number.label]),
    story.photos.map((photo) => [photo.mediaId, photo.when, photo.caption, input.photosPublic[photo.mediaId] === true]),
    story.alsoOn,
    input.sources.map((source) => [source.title, source.outlet, source.publishedOn, source.quote, source.side]),
  ]);
  return fnv1a(canonical);
}

/** What the assistant proposes for one achievement. Nothing here is saved until the owner keeps it. */
export type StoryDraft = {
  problem: string;
  action: string;
  result: string;
  numbers: StoryNumber[];
  sides: Array<{ evidenceId: string; side: StorySide }>;
  questions: string[];
};

const DRAFT_QUESTIONS_MAX = 10;

type Figure =
  /** A count or amount, with its unit (%, a currency, a scale such as k or million). */
  | { kind: "number"; digits: string; unit: string }
  /** A figure glued to letters, such as "Q3", "x10" or "10x". */
  | { kind: "token"; token: string }
  /** A rank, such as "3rd". */
  | { kind: "ordinal"; rank: string }
  /** A date, in whatever form it was written; a month alone has no year. */
  | { kind: "date"; year?: string; month?: string; day?: string };

const UNIT_WORDS: Record<string, string> = {
  "%": "%", percent: "%", "per cent": "%",
  k: "k", thousand: "k",
  m: "m", million: "m",
  b: "bn", bn: "bn", billion: "bn",
  usd: "$", dollar: "$", dollars: "$",
  eur: "€", euro: "€", euros: "€",
  gbp: "£", pound: "£", pounds: "£",
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DAY = "(?:[12]\\d|3[01]|0?[1-9])(?:st|nd|rd|th)?";
// A full stop after a short month name ("Sept. 15") belongs to the date only when a number follows.
const MONTH_END = "(?![a-z])(?:\\.(?=\\s+\\d))?";

const FIGURE = new RegExp(
  "(?<![\\w.])(?:" +
    // 2024-07, 2024-07-15, 2024-7-15
    "(?<iso>\\d{4}-\\d{1,2}(?:-\\d{1,2})?)(?!\\d)" +
    // 15 July 2024, 15th Jul 2024, 15 July
    `|(?<dayFirst>${DAY})\\s+(?<monthAfter>${MONTH})${MONTH_END}(?:,?\\s+(?<yearAfter>\\d{4})(?!\\d))?` +
    // July 2024, July 15, 2024, July 15th 2024, July
    `|(?<month>${MONTH})${MONTH_END}(?:\\s+(?<day>${DAY})(?![\\da-z]))?(?:,?\\s+(?<year>\\d{4})(?!\\d))?` +
    // 40%, $3m, US$5, x10, 10x, 3rd
    "|(?:(?<before>[a-z]+)(?=[\\d$£€]))?(?<sign>[$£€])?\\s?(?<digits>\\d+(?:,\\d{3})*(?:\\.\\d+)?)(?!\\d)" +
    "(?:\\s?(?<unit>%|per cent|percent|thousand|million|billion|bn|usd|eur|gbp|dollars?|euros?|pounds?|k|m|b)(?![a-z])|(?<after>[a-z]+))?" +
    ")",
  "gi",
);

const pad = (value: string) => String(Number(value)).padStart(2, "0");
const monthOf = (name: string) => pad(String(MONTHS.findIndex((month) => month.startsWith(name.slice(0, 3).toLowerCase())) + 1));
const dayOf = (value: string) => pad(value.replace(/\D+$/, ""));

/** The figure a match stands for, or null for a word that only looks like one ("may", "march"). */
function figureOf(match: RegExpMatchArray): Figure | null {
  const group = match.groups!;
  if (group.iso) {
    const [year, month, day] = group.iso.split("-");
    return { kind: "date", year, month: pad(month!), ...(day ? { day: pad(day) } : {}) };
  }
  if (group.monthAfter) {
    return { kind: "date", month: monthOf(group.monthAfter), day: dayOf(group.dayFirst!), ...(group.yearAfter ? { year: group.yearAfter } : {}) };
  }
  if (group.month) {
    // A month with nothing beside it counts only as a capitalised full name, so "we may" or "march on" stay words.
    if (!group.day && !group.year && !(MONTHS.includes(group.month.toLowerCase()) && /^[A-Z]/.test(group.month))) return null;
    return { kind: "date", month: monthOf(group.month), ...(group.day ? { day: dayOf(group.day) } : {}), ...(group.year ? { year: group.year } : {}) };
  }
  const digits = group.digits!.replace(/,/g, "");
  const after = (group.after ?? "").toLowerCase();
  if (/^(st|nd|rd|th)$/.test(after)) return { kind: "ordinal", rank: String(Number(digits)) };
  const sign = group.sign ?? "";
  // Letters before a currency sign name the currency: US$ is the dollar, A$ or NZ$ another one.
  const before = (group.before ?? "").toLowerCase();
  if ((before && !sign) || after) return { kind: "token", token: before + digits + after };
  const currency = sign ? (before && before !== "us" ? before + sign : sign) : "";
  const parts = [currency, UNIT_WORDS[(group.unit ?? "").toLowerCase()] ?? ""].filter(Boolean);
  const money = parts.find((part) => part.endsWith("$") || part === "€" || part === "£") ?? "";
  const scale = parts.find((part) => part === "k" || part === "m" || part === "bn") ?? "";
  const percent = parts.includes("%") ? "%" : "";
  return { kind: "number", digits, unit: [money, scale, percent].join(",") };
}

const BARE = ",,";

/** The figures in a text. */
function figures(value: string): Figure[] {
  return [...value.matchAll(FIGURE)].map(figureOf).filter((figure): figure is Figure => figure !== null);
}

const RANK_WORDS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/** The figures the owner's material holds; a simple written rank ("came first") counts as that rank. */
function materialFigures(material: string): Figure[] {
  const ranks = [...material.matchAll(new RegExp(`\\b(?:${RANK_WORDS.join("|")})\\b`, "gi"))].map(
    (match): Figure => ({ kind: "ordinal", rank: String(RANK_WORDS.indexOf(match[0].toLowerCase()) + 1) }),
  );
  return [...figures(material), ...ranks];
}

/**
 * A figure with a unit needs the same unit in the material; a bare one claims
 * less, so any unit will do. A figure glued to letters needs the same token, a
 * rank the same rank. A date needs a material date that says at least as much,
 * in any form; a material date backs its bare year, and nothing else.
 */
function supported(wanted: Figure, found: readonly Figure[]): boolean {
  switch (wanted.kind) {
    case "date":
      return found.some(
        (figure) =>
          figure.kind === "date" &&
          (["year", "month", "day"] as const).every((part) => wanted[part] === undefined || wanted[part] === figure[part]),
      );
    case "token":
      return found.some((figure) => figure.kind === "token" && figure.token === wanted.token);
    case "ordinal":
      return found.some((figure) => figure.kind === "ordinal" && figure.rank === wanted.rank);
    case "number":
      return found.some(
        (figure) =>
          (figure.kind === "number" && figure.digits === wanted.digits && (wanted.unit === BARE || wanted.unit === figure.unit)) ||
          (figure.kind === "date" && wanted.unit === BARE && figure.year === wanted.digits),
      );
  }
}

function inMaterial(value: string, material: readonly Figure[]): boolean {
  const wanted = figures(value);
  return wanted.length > 0 && wanted.every((figure) => supported(figure, material));
}

/** The text with each figure the material doesn't contain left blank as "…", so it can be asked about without repeating it. */
function blanked(value: string, material: readonly Figure[]): string {
  let result = "";
  let at = 0;
  for (const match of value.matchAll(FIGURE)) {
    const figure = figureOf(match);
    if (!figure || supported(figure, material)) continue;
    result += value.slice(at, match.index) + "…";
    at = match.index + match[0].length;
  }
  return result + value.slice(at);
}

const QUESTION_MAX = 160;

/** What to ask about a blanked text: all of it when short, otherwise the part around the first blank. */
function figureQuestion(blankedText: string): string {
  const plain = blankedText.replace(/[.!?]+$/, "");
  if (plain.length <= QUESTION_MAX) return `What was the figure in: ${plain}?`;
  const blank = Math.max(0, plain.indexOf("…"));
  const start = Math.max(0, blank - QUESTION_MAX / 2);
  const part = plain.slice(start, start + QUESTION_MAX).trim();
  return `What was the figure in: ${start > 0 ? "..." : ""}${part}...?`;
}

/** A part of the story without the sentences that state a figure the material doesn't contain. */
function withoutInvented(part: string, material: readonly Figure[], asked: string[]): string {
  // A short month name ("Sept. 15") doesn't end a sentence, so a date stays whole.
  const sentences = part.split(/(?<=[.!?])(?<!\b(?:jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.)\s+/i);
  const kept = sentences.filter((sentence) => {
    const blank = blanked(sentence, material);
    if (blank === sentence) return true;
    asked.push(figureQuestion(blank));
    return false;
  });
  return kept.length === sentences.length ? part : kept.join(" ");
}

/**
 * Reads the assistant's reply as a story draft. A number is kept only if its
 * digits are in the material it was given, so a made-up figure never reaches
 * the owner as if it were theirs.
 */
export function parseStoryDraft(
  reply: string,
  material: string,
  evidenceIds: readonly string[],
): { ok: true; value: StoryDraft } | { ok: false; error: "draft-unreadable" } {
  let raw: unknown;
  try {
    raw = JSON.parse(stripJsonFence(reply));
  } catch {
    return { ok: false, error: "draft-unreadable" };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "draft-unreadable" };
  const record = raw as Record<string, unknown>;
  if (typeof record.problem !== "string" || typeof record.action !== "string" || typeof record.result !== "string") {
    return { ok: false, error: "draft-unreadable" };
  }
  const inMaterialFigures = materialFigures(material);
  const asked: string[] = [];
  const numbers: StoryNumber[] = [];
  for (const item of Array.isArray(record.numbers) ? record.numbers : []) {
    if (!item || typeof item !== "object") continue;
    const number = item as Record<string, unknown>;
    const value = text(number.value);
    if (!value || value.length > NUMBER_VALUE_MAX || !inMaterial(value, inMaterialFigures)) continue;
    // A label that brings in a figure of its own would pass it on, so the number is left out and asked about.
    const label = text(number.label);
    if (blanked(label, inMaterialFigures) !== label) {
      asked.push(figureQuestion(blanked(label, inMaterialFigures)));
      continue;
    }
    numbers.push({ value, label: text(number.label).slice(0, NUMBER_LABEL_MAX) });
  }
  const known = new Set(evidenceIds);
  const sides: StoryDraft["sides"] = [];
  for (const item of Array.isArray(record.sides) ? record.sides : []) {
    if (!item || typeof item !== "object") continue;
    const side = item as Record<string, unknown>;
    if (typeof side.evidenceId !== "string" || !known.has(side.evidenceId)) continue;
    if (side.side !== "problem" && side.side !== "response") continue;
    if (sides.some((kept) => kept.evidenceId === side.evidenceId)) continue;
    sides.push({ evidenceId: side.evidenceId, side: side.side });
  }
  const [problem, action, result] = [record.problem, record.action, record.result].map((part) =>
    withoutInvented((part as string).trim().slice(0, PART_MAX), inMaterialFigures, asked),
  );
  // Asking about a removed sentence comes first, so the model's own questions are what gets cut.
  const own = (Array.isArray(record.questions) ? record.questions : [])
    .map((question) => blanked(text(question), inMaterialFigures))
    .filter(Boolean)
    .slice(0, Math.max(0, DRAFT_QUESTIONS_MAX - asked.length));
  return {
    ok: true,
    value: {
      problem: problem!,
      action: action!,
      result: result!,
      numbers: numbers.slice(0, NUMBERS_MAX),
      sides,
      questions: [...asked, ...own],
    },
  };
}

const STORY_STOP_WORDS = new Set(
  "the a an and or of to in on for with my me i help turn into make write story stories about this that it".split(" "),
);

function storyWords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter((word) => word.length > 2 && !STORY_STOP_WORDS.has(word)));
}

/** Whether the text names a story, as a whole word: "history" and "storyboard" do not. */
export function mentionsStory(text: string): boolean {
  return /\bstor(?:y|ies)\b/i.test(text);
}

/**
 * Which achievements a request for help with a story is about, found on the
 * computer by shared words with each one's title and wording; nothing is sent
 * anywhere. Up to 3, best first, ties in career order; none unless the owner
 * mentions a story.
 */
export function matchStoryRequest(
  text: string,
  roles: ReadonlyArray<
    Pick<WorkMapRole, "id" | "title" | "organization" | "achievements" | "achievementIds" | "achievementTitles">
  >,
): Array<{ roleId: string; achievementId: string; label: string }> {
  if (!mentionsStory(text)) return [];
  const asked = storyWords(text);
  const found: Array<{ roleId: string; achievementId: string; label: string; score: number }> = [];
  for (const role of roles) {
    const job = [role.title, role.organization].filter(Boolean).join(" at ");
    role.achievements.forEach((wording, index) => {
      const achievementId = role.achievementIds?.[index];
      if (!achievementId) return;
      const title = role.achievementTitles?.[index] ?? "";
      let score = 0;
      for (const word of storyWords(`${title} ${wording}`)) if (asked.has(word)) score += 1;
      if (score === 0) return;
      const name = title || wording;
      found.push({ roleId: role.id, achievementId, label: job ? `${name} \u00b7 ${job}` : name, score });
    });
  }
  // Array sort is stable, so equal scores stay in career order.
  return found
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ score: _score, ...match }) => match);
}
