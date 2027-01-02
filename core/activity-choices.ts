import type { ActivityDayName, ActivityKindFilter, ActivityOrder } from "./career-activity";

/**
 * What an occupant set on Activity: the search, the Filter's kinds and job, the
 * order, which days are folded, and how tall the list's box is. Kept as they left it.
 */
export type ActivityChoices = {
  searchOpen: boolean;
  query: string;
  kinds: ActivityKindFilter[];
  /** A job's id; "" for all jobs. */
  job: string;
  order: ActivityOrder;
  folded: ActivityDayName[];
  /** The list box's height, in pixels. */
  height: number;
  /** The entry open in the reading pane, as "<job id>:<entry id>"; "" when none is. */
  open: string;
};

export const FEED_HEIGHT = { usual: 340, min: 140, max: 900 } as const;

export const DEFAULT_ACTIVITY_CHOICES: ActivityChoices = {
  searchOpen: false,
  query: "",
  kinds: [],
  job: "",
  order: "newest",
  folded: ["This week", "Earlier"],
  height: FEED_HEIGHT.usual,
  open: "",
};

const KINDS: ActivityKindFilter[] = ["shift", "edit", "note", "milestone", "achievement"];
const DAYS: ActivityDayName[] = ["Now", "Today", "Yesterday", "This week", "Earlier"];

/** The known values a stored list holds, in their own order, once each. */
const pick = <T extends string>(list: readonly T[], value: unknown): T[] =>
  Array.isArray(value) ? list.filter((item) => value.includes(item)) : [];

/**
 * The folded days: an empty list stays empty (every day open), sound names are
 * kept, and a list with no day in it falls back to the default.
 */
function readFolded(value: unknown): ActivityDayName[] {
  if (!Array.isArray(value)) return DEFAULT_ACTIVITY_CHOICES.folded;
  if (value.length === 0) return [];
  const days = pick(DAYS, value);
  return days.length > 0 ? days : DEFAULT_ACTIVITY_CHOICES.folded;
}

/** Stored choices, read field by field: whatever is not sound falls back to its default. */
export function readActivityChoices(value: unknown): ActivityChoices {
  if (!value || typeof value !== "object") return DEFAULT_ACTIVITY_CHOICES;
  const raw = value as Record<string, unknown>;
  const height =
    typeof raw.height === "number" && Number.isFinite(raw.height)
      ? Math.round(Math.min(FEED_HEIGHT.max, Math.max(FEED_HEIGHT.min, raw.height)))
      : FEED_HEIGHT.usual;
  return {
    searchOpen: typeof raw.searchOpen === "boolean" ? raw.searchOpen : DEFAULT_ACTIVITY_CHOICES.searchOpen,
    query: typeof raw.query === "string" ? raw.query : "",
    kinds: pick(KINDS, raw.kinds),
    job: typeof raw.job === "string" ? raw.job : "",
    order: raw.order === "oldest" ? "oldest" : "newest",
    folded: readFolded(raw.folded),
    height,
    open: typeof raw.open === "string" ? raw.open : "",
  };
}
