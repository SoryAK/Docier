import { stripJsonFence } from "./resume-extract";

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

/** Which part of the story a source backs: the problem, or what I did about it. */
export type StorySide = "problem" | "response";

const PART_MAX = 4000;
const NUMBERS_MAX = 12;
const PHOTOS_MAX = 12;
const NUMBER_VALUE_MAX = 60;
const NUMBER_LABEL_MAX = 120;
const CAPTION_MAX = 300;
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
    value: { problem, action, result, numbers, photos, alsoOn: ids(record.alsoOn), featured: record.featured === true, check: null },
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

type Figure = {
  digits: string;
  unit: string;
  /** Set for a figure glued to letters, such as "Q3", "x10" or "10x". */
  token?: string;
  /** Set for a date written as 2024-07 or 2024-07-15; its digits are the year. */
  date?: string;
};

const UNIT_WORDS: Record<string, string> = {
  "%": "%", percent: "%", "per cent": "%",
  k: "k", thousand: "k",
  m: "m", million: "m",
  b: "bn", bn: "bn", billion: "bn",
  usd: "$", dollar: "$", dollars: "$",
  eur: "€", euro: "€", euros: "€",
  gbp: "£", pound: "£", pounds: "£",
};

// Groups: 1 = an ISO date, 2 = letters before the figure, 3 = currency sign, 4 = the digits, 5 = the unit, 6 = letters glued after the digits.
const FIGURE =
  /(?<![\w.])(?:(\d{4}-\d{2}(?:-\d{2})?)(?!\d)|(?:([a-z]+)(?=[\d$£€]))?([$£€])?\s?(\d+(?:,\d{3})*(?:\.\d+)?)(?!\d)(?:\s?(%|per cent|percent|thousand|million|billion|bn|usd|eur|gbp|dollars?|euros?|pounds?|k|m|b)(?![a-z])|([a-z]+))?)/gi;

function figureOf(match: RegExpMatchArray): Figure {
  // A date backs a bare year, never its month or day; a full date needs the same date.
  if (match[1]) return { digits: match[1].slice(0, 4), unit: BARE, date: match[1] };
  const digits = match[4]!.replace(/,/g, "");
  // Letters before a currency sign (US$, A$) name the currency; they don't change the figure.
  const before = match[3] ? "" : (match[2] ?? "");
  const after = /^(st|nd|rd|th)$/i.test(match[6] ?? "") ? "" : (match[6] ?? "");
  if (before || after) return { digits, unit: BARE, token: (before + digits + after).toLowerCase() };
  const parts = [match[3] ?? "", UNIT_WORDS[(match[5] ?? "").toLowerCase()] ?? ""].filter(Boolean);
  const currency = parts.find((part) => "$€£".includes(part)) ?? "";
  const scale = parts.find((part) => part === "k" || part === "m" || part === "bn") ?? "";
  const percent = parts.includes("%") ? "%" : "";
  return { digits, unit: [currency, scale, percent].join(",") };
}

const BARE = ",,";

/** The figures in a text, each with its unit (%, a currency, a scale such as k or million). */
function figures(value: string): Figure[] {
  return [...value.matchAll(FIGURE)].map(figureOf);
}

/**
 * A figure with a unit needs the same unit in the material; a bare one claims
 * less, so any unit will do. A figure glued to letters ("Q3", "x10") needs the
 * same token.
 */
function supported(wanted: Figure, found: readonly Figure[]): boolean {
  if (wanted.date) return found.some((figure) => figure.date !== undefined && figure.date.startsWith(wanted.date!));
  if (wanted.token) return found.some((figure) => figure.token === wanted.token);
  return found.some((figure) => !figure.token && figure.digits === wanted.digits && (wanted.unit === BARE || wanted.unit === figure.unit));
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
    if (supported(figureOf(match), material)) continue;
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
  const sentences = part.split(/(?<=[.!?])\s+/);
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
  const inMaterialFigures = figures(material);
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
