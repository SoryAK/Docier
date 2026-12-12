import { careerPageTools, publishesProfilePhoto, type CareerPageTool } from "./career-page";
import type { PersonalTool } from "./personal-tools";
import { uniformLine, type EquipmentItem, type UniformItem } from "./role-gear";
import { EMPTY_COMMUTE, EMPTY_LEAVING, EMPTY_RATINGS, type RoleCommute, type RoleLeaving, type RoleRatings } from "./role-reflection";
import type { RoleEdit } from "./role-edits";
import { EMPTY_GLANCE, type RoleGlanceChoice } from "./role-glance";
import { EMPTY_PAY, type PayEvent, type RolePay, type TimeOffBalance } from "./role-pay";
import { EMPTY_SCHEDULE, EMPTY_TEAM, type RolePromotion, type RoleSchedule, type RoleShift, type RoleTeam } from "./role-work-setup";
import type { RolePerson } from "./role-people";
import type { RoleDocument } from "./role-documents";
import type { AchievementLinks } from "./role-achievements";
import { storyHash, storyReady, storySide, type AchievementStory, type StoryNumber, type StorySide } from "./impact-story";
import type { CanvasBoard } from "./canvas-board";
import { formatHistoryPlace } from "./career-history";
import type { ProjectionVisibility } from "./projection";
import {
  canonicalFacts,
  type CareerFactVersion,
} from "./career-memory";
import {
  stableStringify,
  type ChangeOperation,
} from "./governance";

export type WorkMapLocation = {
  id: string;
  label: string;
  address: string;
  latitude: number;
  longitude: number;
  kind: "primary" | "site" | "client" | "travel";
  isPublic: boolean;
};

export type WorkMapMedia = {
  id: string;
  kind: "photo" | "video" | "attachment";
  title: string;
  url: string;
  caption: string;
  isPublic: boolean;
};

export function roleCoverPhoto(media: WorkMapMedia[]): WorkMapMedia | null {
  for (let index = media.length - 1; index >= 0; index -= 1) {
    const item = media[index];
    if (item?.kind === "photo") return item;
  }
  return null;
}

export const LINKED_EVIDENCE_KINDS = [
  "review",
  "article",
  "talk",
  "press-release",
  "social-post",
  "award",
] as const;

export const LINKED_EVIDENCE_CREDITS = ["names-me", "about-my-work"] as const;

export type LinkedEvidence = {
  id: string;
  evidenceId: string | null;
  url: string;
  title: string;
  outlet: string;
  publishedOn: string;
  kind: (typeof LINKED_EVIDENCE_KINDS)[number];
  contribution: string;
  credit: (typeof LINKED_EVIDENCE_CREDITS)[number];
  quote: string;
  timestamp: string;
  /**
   * What this evidence backs. An achievement is pinned by its id, with its
   * current statement alongside; pins saved before ids, and published copies,
   * may carry the statement alone.
   */
  pin:
    | { kind: "achievement"; id?: string; statement: string; side?: StorySide }
    | { kind: "event"; id: string }
    | null;
  isPublic: boolean;
};

export type PreparedLinkedEvidence = Omit<LinkedEvidence, "id" | "evidenceId">;

export type PublishedLinkedEvidence = Omit<LinkedEvidence, "evidenceId">;

export type LinkedEvidenceError =
  | "url-invalid"
  | "title-required"
  | "kind-invalid"
  | "credit-invalid"
  | "pin-missing"
  | "date-invalid"
  | "timestamp-invalid";

export function prepareLinkedEvidence(
  input: Record<string, unknown>,
  role: Pick<WorkMapRole, "achievements" | "achievementIds" | "details">,
):
  | { ok: true; value: PreparedLinkedEvidence }
  | { ok: false; error: LinkedEvidenceError } {
  const url = text(input.url);
  if (!isLinkedEvidenceUrl(url)) return { ok: false, error: "url-invalid" };
  const title = text(input.title);
  if (!title) return { ok: false, error: "title-required" };
  const kind = oneOf(LINKED_EVIDENCE_KINDS, input.kind);
  if (!kind) return { ok: false, error: "kind-invalid" };
  const credit = oneOf(LINKED_EVIDENCE_CREDITS, input.credit);
  if (!credit) return { ok: false, error: "credit-invalid" };
  const pin = linkedEvidencePin(input.pin, role);
  if (pin === undefined) return { ok: false, error: "pin-missing" };
  const publishedOn = text(input.publishedOn);
  if (publishedOn && !isCalendarDate(publishedOn)) {
    return { ok: false, error: "date-invalid" };
  }
  const timestamp = text(input.timestamp);
  if (timestamp && !/^(?:\d+:[0-5]\d:[0-5]\d|\d{1,3}:[0-5]\d)$/.test(timestamp)) {
    return { ok: false, error: "timestamp-invalid" };
  }
  return {
    ok: true,
    value: {
      url,
      title,
      outlet: text(input.outlet),
      publishedOn,
      kind,
      contribution: text(input.contribution),
      credit,
      quote: text(input.quote),
      timestamp,
      pin,
      isPublic: input.isPublic === true,
    },
  };
}

export function groupLinkedEvidence<T extends Pick<LinkedEvidence, "pin">>(
  achievements: string[],
  items: T[] | undefined,
  achievementIds?: readonly string[],
): { achievements: Array<{ statement: string; evidence: T[] }>; other: T[] } {
  const grouped = achievements.map((statement, index) => ({ statement, id: achievementIds?.[index], evidence: [] as T[] }));
  const other: T[] = [];
  for (const item of items ?? []) {
    const pin = item.pin?.kind === "achievement" ? item.pin : null;
    const wanted = pin ? pin.statement.trim().toLowerCase() : null;
    // By id when both sides have one; by statement for older pins and published copies.
    const home = pin
      ? (pin.id ? grouped.find((entry) => entry.id === pin.id) : undefined) ??
        grouped.find((entry) => entry.statement.trim().toLowerCase() === wanted)
      : undefined;
    if (home) home.evidence.push(item);
    else other.push(item);
  }
  return { achievements: grouped.map(({ statement, evidence }) => ({ statement, evidence })), other };
}

/**
 * Each of a job's own stories under the line it grows from. A story is taken
 * once, so two lines worded the same each keep their own; any story left
 * (from another job, or whose line isn't here) goes in `extra`.
 */
export function groupStories(
  achievements: readonly string[],
  stories: readonly PublishedStory[] | undefined,
): { byLine: Array<PublishedStory | undefined>; extra: PublishedStory[] } {
  const unused = [...(stories ?? [])];
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const byLine = achievements.map((statement) => {
    const at = unused.findIndex((story) => !story.fromRoleId && same(story.statement, statement));
    return at < 0 ? undefined : unused.splice(at, 1)[0];
  });
  return { byLine, extra: unused };
}

/**
 * A stored pin, read against the role's achievements as they are now: an
 * achievement pin gets its id (matched by statement, for older pins) and its
 * current statement. A pin to an achievement that's gone becomes null; a
 * statement that matches nothing is kept as it was.
 */
export function resolveAchievementPin(
  pin: LinkedEvidence["pin"],
  achievements: readonly string[],
  achievementIds: readonly string[] | undefined,
): LinkedEvidence["pin"] {
  if (!pin || pin.kind !== "achievement") return pin;
  const ids = achievementIds ?? [];
  const side = pin.side ? { side: pin.side } : {};
  if (pin.id) {
    const index = ids.indexOf(pin.id);
    return index >= 0 ? { kind: "achievement", id: pin.id, statement: achievements[index]!.trim(), ...side } : null;
  }
  const wanted = pin.statement.trim().toLowerCase();
  const index = achievements.findIndex((achievement) => achievement.trim().toLowerCase() === wanted);
  if (index < 0) return pin;
  const id = ids[index];
  return id
    ? { kind: "achievement", id, statement: achievements[index]!.trim(), ...side }
    : { kind: "achievement", statement: achievements[index]!.trim(), ...side };
}

export function prepareLinkedEvidenceDelete(input: {
  id?: unknown;
}):
  | { ok: true; value: { id: string } }
  | { ok: false; error: "linked-evidence-missing" } {
  const id = text(input.id);
  if (!id) return { ok: false, error: "linked-evidence-missing" };
  return { ok: true, value: { id } };
}

export function linkedEvidenceFromPage(page: {
  url: string;
  title: string;
  meta: Record<string, string>;
}): Pick<LinkedEvidence, "title" | "outlet" | "publishedOn" | "kind"> {
  const published = text(page.meta["article:published_time"]).slice(0, 10);
  return {
    title: text(page.meta["og:title"]) || text(page.title),
    outlet: text(page.meta["og:site_name"]) || pageHost(page.url),
    publishedOn: isCalendarDate(published) ? published : "",
    kind: text(page.meta["og:type"]).startsWith("video") ? "talk" : "article",
  };
}

function pageHost(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function linkedEvidencePin(
  value: unknown,
  role: Pick<WorkMapRole, "achievements" | "achievementIds" | "details">,
): LinkedEvidence["pin"] | undefined {
  if (value == null) return null;
  if (typeof value !== "object") return undefined;
  const pin = value as Record<string, unknown>;
  if (pin.kind === "event") {
    const id = text(pin.id);
    return role.details.events.some((event) => event.id === id)
      ? { kind: "event", id }
      : undefined;
  }
  if (pin.kind === "achievement") {
    const id = text(pin.id);
    const side: { side?: StorySide } = pin.side === "problem" || pin.side === "response" ? { side: pin.side } : {};
    if (id) {
      return (role.achievementIds ?? []).includes(id)
        ? resolveAchievementPin({ kind: "achievement", id, statement: "", ...side }, role.achievements, role.achievementIds) ?? undefined
        : undefined;
    }
    const resolved = resolveAchievementPin(
      { kind: "achievement", statement: text(pin.statement), ...side },
      role.achievements,
      role.achievementIds,
    );
    // A statement must match an achievement on the role.
    return resolved && resolved.kind === "achievement" && role.achievements.some((a) => a.trim() === resolved.statement)
      ? resolved
      : undefined;
  }
  return undefined;
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function oneOf<T extends string>(allowed: readonly T[], value: unknown): T | null {
  return (allowed as readonly unknown[]).includes(value) ? (value as T) : null;
}

export function isLinkedEvidenceUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export type WorkMapMoment = {
  id: string;
  date: string;
  title: string;
  detail: string;
  isPublic: boolean;
};

export type WorkMapColleague = {
  id: string;
  name: string;
  title: string;
  note: string;
  url: string;
};

export const WORK_MAP_OVERVIEW_FIELDS = [
  { key: "achievements", label: "Achievements" },
  { key: "events", label: "Events" },
  { key: "media", label: "Media" },
  { key: "tools", label: "Tools" },
  { key: "milestones", label: "Milestones" },
  { key: "skills", label: "Skills" },
  { key: "equipment", label: "Equipment" },
  { key: "colleagues", label: "Worked with" },
] as const;

export type WorkMapOverviewField =
  (typeof WORK_MAP_OVERVIEW_FIELDS)[number]["key"];

export const DEFAULT_WORK_MAP_OVERVIEW_FIELDS: WorkMapOverviewField[] = [
  "achievements",
  "events",
  "media",
  "tools",
];

export type WorkMapRoleDetails = {
  summary: string;
  website: string;
  linkedin: string;
  instagram: string;
  facebook: string;
  x: string;
  youtube: string;
  colleagues: WorkMapColleague[];
  overviewFields: WorkMapOverviewField[] | null;
  techStack: string[];
  milestones: WorkMapMoment[];
  events: WorkMapMoment[];
  notes: WorkMapMoment[];
  /** The rate and how it was paid. Only `amount`, `currency`, and `period` can be published. */
  compensation: RolePay;
  /** Raises, bonuses, and adjustments, by month. Never published. */
  payHistory: PayEvent[];
  benefitNotes: string;
  /** Time off by year and kind. Never published. */
  timeOff: TimeOffBalance[];
  schedule: RoleSchedule;
  /** Named shifts, e.g. "Nights 23:00–07:00". */
  shifts: RoleShift[];
  /** Who you reported to, the department, and the team's size. */
  team: RoleTeam;
  benefits: string[];
  paidTimeOff: string;
  environment: string;
  growth: string;
  departure: string;
  workplaceRating: number | null;
  /** Ratings by area, 1 to 5. Never published. */
  ratings: RoleRatings;
  /** Why you left, as a reason, and whether you'd go back. Never published. */
  leaving: RoleLeaving;
  /** Never published. */
  commute: RoleCommute;
  uniform: string;
  uniformItems: UniformItem[];
  /** Names only, kept in step with `equipmentItems`: what your page can show. */
  equipment: string[];
  equipmentItems: EquipmentItem[];
  skills: string[];
  skillsGained: string[];
  promotions: RolePromotion[];
  /** What shows in the line under the role's name by choice. Never published. */
  glance: RoleGlanceChoice;
  share: WorkMapShare;
};

export type WorkMapShare = {
  growth: boolean;
  departure: boolean;
  schedule: boolean;
  benefits: boolean;
  paidTimeOff: boolean;
  environment: boolean;
  workplaceRating: boolean;
  equipment: boolean;
  uniform: boolean;
  /** Department and team size; never the name of who you reported to. */
  team: boolean;
};

export type WorkMapClaim = {
  text: string;
  factId: string;
  factVersion: number;
  evidenceIds: string[];
};

export type WorkMapRole = {
  id: string;
  kind: "job" | "school" | "internship";
  title: string;
  organization: string;
  locationLabel: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  description: string;
  achievements: string[];
  achievementIds?: string[];
  /** The month each achievement happened (YYYY-MM), or "" when not set; same order as `achievements`. */
  achievementDates?: string[];
  /** Each achievement's short title, or "" when it has none; its statement is the description. */
  achievementTitles?: string[];
  /** What each achievement is linked to on this role; same order as `achievements`. */
  achievementLinks?: AchievementLinks[];
  /** Each achievement's story, or null when it has none; same order as `achievements`. */
  achievementStories?: Array<AchievementStory | null>;
  factId: string | null;
  factVersion: number | null;
  evidenceIds: string[];
  claims: WorkMapClaim[];
  locations: WorkMapLocation[];
  media: WorkMapMedia[];
  linkedEvidence: LinkedEvidence[];
  details: WorkMapRoleDetails;
  canvasBoards?: CanvasBoard[];
  canvasRevision?: number;
  /** My Network contacts linked to this role. */
  people?: RolePerson[];
  /** Files from Documents kept with the role. Never published. */
  documents?: RoleDocument[];
  /** Changes made to this role, newest first. Never published. */
  edits?: RoleEdit[];
};

export type WorkMapPublishSection =
  | "profile"
  | "history"
  | "map"
  | "milestones"
  | "media"
  | "evidence"
  | "skills"
  | "tools"
  | "stories"
  | "contact";

export type WorkMapPublicationSettings = {
  slug: string;
  targetRole: string;
  theme: "dark" | "light" | "system";
  visibility: ProjectionVisibility;
  sections: WorkMapPublishSection[];
  hideCurrentEmployer: boolean;
  showExactLocations: boolean;
  expiresAt: string | null;
  /** Saved since Tools became a section, so leaving it out was the owner's choice. */
  toolsOffered?: boolean;
  /** Saved since Stories became a section, so leaving it out was the owner's choice. */
  storiesOffered?: boolean;
};

export function publicationAllowsSnapshot(
  visibility: WorkMapPublicationSettings["visibility"],
): boolean {
  return visibility !== "private";
}

type PublicationLinkGap = {
  ok: false;
  reason: "private" | "access-controlled" | "slug" | "origin";
};

export type PublicationLink = { ok: true; url: string } | PublicationLinkGap;

export type PublicationEmbed = { ok: true; page: string; code: string } | PublicationLinkGap;

export function publicationLink(input: {
  origin: string | null | undefined;
  slug: string;
  visibility: WorkMapPublicationSettings["visibility"];
}): PublicationLink {
  if (input.visibility === "private") return { ok: false, reason: "private" };
  if (input.visibility === "access-controlled") {
    return { ok: false, reason: "access-controlled" };
  }
  const slug = normalizeSlug(input.slug);
  if (!slug) return { ok: false, reason: "slug" };
  const origin = embedOrigin(input.origin);
  if (!origin) return { ok: false, reason: "origin" };
  return { ok: true, url: `${origin}/r/${encodeURIComponent(slug)}` };
}

export function publicationEmbed(input: {
  origin: string | null | undefined;
  slug: string;
  visibility: WorkMapPublicationSettings["visibility"];
}): PublicationEmbed {
  const link = publicationLink(input);
  if (!link.ok) return link;
  const page = `${link.url}?embed=1`;
  const code = `<iframe src="${page}" title="Career" width="100%" height="640" style="border:0"></iframe>`;
  return { ok: true, page, code };
}

function embedOrigin(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function publicationNeedsAudienceConfirm(input: {
  visibility: WorkMapPublicationSettings["visibility"];
  liveStatus?: string | null;
}): boolean {
  return (
    !publicationAllowsSnapshot(input.visibility) ||
    input.liveStatus !== "published"
  );
}

export function prepareWorkMapRoleDelete(input: {
  id?: unknown;
}):
  | { ok: true; value: { id: string } }
  | { ok: false; error: "role-missing" } {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id) return { ok: false, error: "role-missing" };
  return { ok: true, value: { id } };
}

export function prepareWorkMapRoleCreate(input: {
  kind?: unknown;
}):
  | { ok: true; value: { kind: WorkMapRole["kind"] } }
  | { ok: false; error: "kind-invalid" } {
  if (
    input.kind === "job" ||
    input.kind === "internship" ||
    input.kind === "school"
  ) {
    return { ok: true, value: { kind: input.kind } };
  }
  return { ok: false, error: "kind-invalid" };
}

export type WorkMapRoleDraft = {
  kind: WorkMapRole["kind"];
  title: string;
  organization: string;
  locationLabel: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  description: string;
  achievements: string[];
};

function draftText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Details for a new role. A kind alone stays blank. Naming fields with no name are refused. */
export function prepareWorkMapRoleDraft(input: {
  kind?: unknown;
  title?: unknown;
  organization?: unknown;
  locationLabel?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  isCurrent?: unknown;
  description?: unknown;
  achievements?: unknown;
}):
  | { ok: true; value: WorkMapRoleDraft }
  | { ok: false; error: "kind-invalid" | "name-required" } {
  const kind = prepareWorkMapRoleCreate(input);
  if (!kind.ok) return kind;
  const title = draftText(input.title);
  const organization = draftText(input.organization);
  if (("title" in input || "organization" in input) && !title && !organization) {
    return { ok: false, error: "name-required" };
  }
  const achievements = Array.isArray(input.achievements)
    ? input.achievements
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
  return {
    ok: true,
    value: {
      kind: kind.value.kind,
      title,
      organization,
      locationLabel: draftText(input.locationLabel),
      startDate: draftText(input.startDate),
      endDate: draftText(input.endDate),
      isCurrent: input.isCurrent === true,
      description: draftText(input.description),
      achievements,
    },
  };
}

/**
 * A story as the page shows it: the achievement it grows from, its three parts,
 * and only the photos and sources the page's privacy controls allow.
 */
export type PublishedStory = {
  achievementId: string;
  statement: string;
  title: string;
  date: string;
  problem: string;
  action: string;
  result: string;
  numbers: StoryNumber[];
  photos: Array<{ url: string; caption: string; when: "before" | "after" }>;
  sources: Array<PublishedLinkedEvidence & { side: StorySide }>;
  /** Set when the story belongs to another job and is also shown here. */
  fromRoleId?: string;
  /** False only in the owner's preview, for a ready story not yet checked. */
  checked: boolean;
};

export type WorkMapSnapshot = {
  id: string;
  occupantId: string;
  slug: string;
  visibility: ProjectionVisibility;
  targetRole: string;
  theme: WorkMapPublicationSettings["theme"];
  profile: {
    displayName: string;
    headline: string;
    city: string;
    state: string;
    bio: string;
    links: { linkedin: string; github: string; portfolio: string };
    /** The owner's photo: a local address until published, then image data, or "". Older pages have none. */
    photoUrl?: string;
  };
  roles: Array<{
    id: string;
    kind: WorkMapRole["kind"];
    title: string;
    organization: string;
    span: string;
    /** Month dates (YYYY-MM, or ""), so a lone date says whether it's a start or an end. Older pages have none. */
    startDate?: string;
    endDate?: string;
    isCurrent?: boolean;
    place: string;
    description: string;
    achievements: string[];
    locations: WorkMapLocation[];
    media: WorkMapMedia[];
    linkedEvidence: PublishedLinkedEvidence[];
    /** Missing on pages published before stories existed. */
    stories: PublishedStory[];
    milestones: WorkMapMoment[];
    events: WorkMapMoment[];
    techStack: string[];
    skills: string[];
    growth?: string;
    departure?: string;
    schedule?: WorkMapRoleDetails["schedule"];
    team?: { department: string; size: number | null };
    promotions?: RolePromotion[];
    skillsGained?: string[];
    benefits?: string[];
    paidTimeOff?: string;
    environment?: string;
    workplaceRating?: number;
    equipment?: string[];
    uniform?: string;
    compensation?: {
      currency: string;
      period: "hourly" | "annual";
      amount: number | null;
    };
  }>;
  skills: string[];
  /** The tools chosen for the page. Missing on pages published before tools could be. */
  tools?: CareerPageTool[];
  /** The one story the page leads with, named only when it is itself published. */
  featuredStory?: { roleId: string; achievementId: string };
  sections: WorkMapPublishSection[];
  expiresAt: string | null;
  sourceFingerprint: string;
  createdAt: string;
};

export const EMPTY_WORK_MAP_DETAILS: WorkMapRoleDetails = {
  summary: "",
  website: "",
  linkedin: "",
  instagram: "",
  facebook: "",
  x: "",
  youtube: "",
  colleagues: [],
  overviewFields: null,
  techStack: [],
  milestones: [],
  events: [],
  notes: [],
  compensation: { ...EMPTY_PAY },
  payHistory: [],
  benefitNotes: "",
  timeOff: [],
  schedule: { ...EMPTY_SCHEDULE },
  shifts: [],
  team: { ...EMPTY_TEAM },
  benefits: [],
  paidTimeOff: "",
  environment: "",
  growth: "",
  departure: "",
  workplaceRating: null,
  ratings: { ...EMPTY_RATINGS },
  leaving: { ...EMPTY_LEAVING },
  commute: { ...EMPTY_COMMUTE },
  uniform: "",
  uniformItems: [],
  equipment: [],
  equipmentItems: [],
  skills: [],
  skillsGained: [],
  promotions: [],
  glance: { ...EMPTY_GLANCE },
  share: {
    growth: false,
    departure: false,
    schedule: false,
    benefits: false,
    paidTimeOff: false,
    environment: false,
    workplaceRating: false,
    equipment: false,
    uniform: false,
    team: false,
  },
};

export function normalizeWorkMapDetails(
  details: Partial<WorkMapRoleDetails> | null | undefined,
): WorkMapRoleDetails {
  const empty = structuredClone(EMPTY_WORK_MAP_DETAILS);
  return {
    ...empty,
    ...details,
    compensation: { ...empty.compensation, ...details?.compensation },
    payHistory: Array.isArray(details?.payHistory) ? details.payHistory : [],
    timeOff: Array.isArray(details?.timeOff) ? details.timeOff : [],
    schedule: { ...empty.schedule, ...details?.schedule },
    team: { ...empty.team, ...details?.team },
    ratings: { ...empty.ratings, ...details?.ratings },
    leaving: { ...empty.leaving, ...details?.leaving },
    commute: { ...empty.commute, ...details?.commute },
    equipmentItems: Array.isArray(details?.equipmentItems) ? details.equipmentItems : [],
    uniformItems: Array.isArray(details?.uniformItems) ? details.uniformItems : [],
    glance: { pay: details?.glance?.pay === true },
    share: { ...empty.share, ...details?.share },
    summary: typeof details?.summary === "string" ? details.summary.trim() : "",
    website: workMapLink(details?.website),
    linkedin: workMapLink(details?.linkedin),
    instagram: workMapLink(details?.instagram),
    facebook: workMapLink(details?.facebook),
    x: workMapLink(details?.x),
    youtube: workMapLink(details?.youtube),
    colleagues: workMapColleagues(details?.colleagues),
    overviewFields: workMapOverviewFields(details?.overviewFields),
  };
}

export function workMapOverviewFields(
  value: unknown,
): WorkMapOverviewField[] | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return null;
  const allowed = new Set<string>(WORK_MAP_OVERVIEW_FIELDS.map((field) => field.key));
  const seen = new Set<string>();
  const fields: WorkMapOverviewField[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !allowed.has(item) || seen.has(item)) continue;
    seen.add(item);
    fields.push(item as WorkMapOverviewField);
  }
  return fields;
}

export function workMapLink(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed && isLinkedEvidenceUrl(trimmed) ? trimmed : "";
}

export function workMapColleagues(value: unknown): WorkMapColleague[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const id = typeof row.id === "string" ? row.id.trim() : "";
    if (!name || !id) return [];
    return [{
      id,
      name,
      title: typeof row.title === "string" ? row.title.trim() : "",
      note: typeof row.note === "string" ? row.note.trim() : "",
      url: workMapLink(row.url),
    }];
  });
}

export function buildWorkMapSnapshot(input: {
  id: string;
  occupantId: string;
  profile: {
    fullName: string;
    headline: string;
    city: string;
    state: string;
    bio: string;
    linkedinUrl: string;
    githubUrl: string;
    portfolioUrl: string;
    /** The owner's own photo, when they've added one. */
    avatarUrl?: string | null;
  };
  roles: WorkMapRole[];
  skills: string[];
  tools?: PersonalTool[];
  settings: WorkMapPublicationSettings;
  sourceFingerprint: string;
  createdAt: string;
  previewLocations?: boolean;
  /** The owner's preview also shows ready stories that haven't been checked, marked so. */
  previewStories?: boolean;
}): WorkMapSnapshot {
  const settings = input.settings;
  const restricted =
    settings.visibility === "stealth" ||
    settings.visibility === "anonymous";
  const anonymous = settings.visibility === "anonymous";
  const sections = new Set(settings.sections);
  const storyRules = {
    showMedia: sections.has("media"),
    showSources: sections.has("evidence") && !anonymous,
    preview: input.previewStories === true,
  };
  // A story never overrides the page's privacy: an anonymous page tells none.
  const storiesOn = sections.has("history") && sections.has("stories") && !anonymous;
  const roles = sections.has("history")
    ? input.roles.map((role) => ({
        id: role.id,
        kind: role.kind,
        title: role.title,
        organization:
          restricted && role.isCurrent && settings.hideCurrentEmployer
            ? "Current employer"
            : anonymous
              ? "Verified organization"
              : role.organization,
        span: formatSpan(role.startDate, role.endDate, role.isCurrent),
        startDate: role.startDate.slice(0, 7),
        endDate: role.isCurrent ? "" : role.endDate.slice(0, 7),
        isCurrent: role.isCurrent,
        place: anonymous ? "" : publicRolePlace(role),
        description: anonymous ? "" : role.description,
        achievements: anonymous ? [] : role.achievements,
        locations: sections.has("map")
          ? role.locations
              .filter((location) => input.previewLocations || location.isPublic)
              .map((location) =>
                settings.showExactLocations
                  ? location
                  : {
                      ...location,
                      address: publicSitePlace(location.address, role.organization),
                      latitude: input.previewLocations
                        ? location.latitude
                        : roundCoordinate(location.latitude),
                      longitude: input.previewLocations
                        ? location.longitude
                        : roundCoordinate(location.longitude),
                    },
              )
          : [],
        media: sections.has("media")
          ? role.media.filter((item) => item.isPublic)
          : [],
        linkedEvidence:
          sections.has("evidence") && !anonymous
            ? publishedLinkedEvidence(role, sections.has("milestones"))
            : [],
        stories: storiesOn ? publishedStories(input.roles, role, storyRules) : [],
        milestones: sections.has("milestones")
          ? role.details.milestones.filter((item) => item.isPublic)
          : [],
        events: sections.has("milestones")
          ? role.details.events.filter((item) => item.isPublic)
          : [],
        techStack: role.details.techStack,
        skills: role.details.skills,
        ...publishedRoleConditions(role.details),
      }))
    : [];
  const featuredStory = storiesOn ? featuredPublishedStory(input.roles, roles) : undefined;
  return {
    id: input.id,
    occupantId: input.occupantId,
    slug: normalizeSlug(settings.slug),
    visibility: settings.visibility,
    targetRole: settings.targetRole,
    theme: settings.theme,
    profile: {
      displayName: restricted
        ? "Verified career professional"
        : input.profile.fullName,
      headline: input.profile.headline,
      city: settings.showExactLocations ? input.profile.city : "",
      state: input.profile.state,
      bio: anonymous ? "" : input.profile.bio,
      // A face says who it is, so a page that hides the owner never shows one.
      photoUrl: publishesProfilePhoto(settings, input.profile.avatarUrl) ? input.profile.avatarUrl ?? "" : "",
      links: restricted
        ? { linkedin: "", github: "", portfolio: "" }
        : {
            linkedin: input.profile.linkedinUrl,
            github: input.profile.githubUrl,
            portfolio: input.profile.portfolioUrl,
          },
    },
    roles,
    skills: sections.has("skills") ? input.skills : [],
    tools: sections.has("tools") ? careerPageTools(input.tools ?? [], roles) : [],
    ...(featuredStory ? { featuredStory } : {}),
    sections: [...new Set(settings.sections)],
    expiresAt: settings.expiresAt,
    sourceFingerprint: input.sourceFingerprint,
    createdAt: input.createdAt,
  };
}

/** The public evidence pinned to one achievement, with its side; the same rules as the page's own evidence. */
function storySources(role: WorkMapRole, achievementId: string): PublishedStory["sources"] {
  return publishedLinkedEvidence(role, false).flatMap((item) =>
    item.pin?.kind === "achievement" && item.pin.id === achievementId ? [{ ...item, side: storySide(item.pin) }] : [],
  );
}

/**
 * What the owner vouches for when they confirm a story, built from the role as
 * it is now. A photo or source made private changes it, so the story asks again.
 */
export function storyHashFor(role: WorkMapRole, achievementId: string): string {
  const index = role.achievementIds?.indexOf(achievementId) ?? -1;
  const story = index >= 0 ? role.achievementStories?.[index] : null;
  if (!story) return "";
  return storyHash({
    title: role.achievementTitles?.[index] ?? "",
    statement: role.achievements[index] ?? "",
    date: role.achievementDates?.[index] ?? "",
    story,
    photosPublic: Object.fromEntries(role.media.map((item) => [item.id, item.isPublic])),
    sources: storySources(role, achievementId).map((item) => ({
      title: item.title,
      outlet: item.outlet,
      publishedOn: item.publishedOn,
      quote: item.quote,
      side: item.side,
    })),
  });
}

/**
 * The stories from other jobs that also appear on this one, each with the job
 * it lives on: Career History shows them under this job, and editing opens the
 * home job's own editor.
 */
export function storiesAlsoOn(
  roles: WorkMapRole[],
  roleId: string,
): Array<{ home: WorkMapRole; achievementId: string; title: string }> {
  const found: Array<{ home: WorkMapRole; achievementId: string; title: string }> = [];
  for (const home of roles) {
    if (home.id === roleId) continue;
    (home.achievementStories ?? []).forEach((story, index) => {
      const achievementId = home.achievementIds?.[index];
      if (!story || !achievementId || !story.alsoOn.includes(roleId)) return;
      found.push({ home, achievementId, title: home.achievementTitles?.[index] || home.achievements[index] || "" });
    });
  }
  return found;
}

/** The stories shown on one job: its own, and those from other jobs that list it under "Also on". */
function publishedStories(
  roles: WorkMapRole[],
  shownOn: WorkMapRole,
  rules: { showMedia: boolean; showSources: boolean; preview: boolean },
): PublishedStory[] {
  const result: PublishedStory[] = [];
  for (const home of roles) {
    const fromHere = home.id === shownOn.id;
    (home.achievementStories ?? []).forEach((story, index) => {
      const achievementId = home.achievementIds?.[index];
      if (!story || !achievementId || !storyReady(story)) return;
      if (!fromHere && !story.alsoOn.includes(shownOn.id)) return;
      const current = storyHashFor(home, achievementId);
      const confirmed = story.check?.decision === "confirmed" && story.check.hash === current;
      const leftOff = story.check?.decision === "left-off" && story.check.hash === current;
      if (!confirmed && !(rules.preview && !leftOff)) return;
      const photos = new Map(home.media.filter((item) => item.isPublic).map((item) => [item.id, item]));
      result.push({
        achievementId,
        statement: home.achievements[index] ?? "",
        title: home.achievementTitles?.[index] ?? "",
        date: home.achievementDates?.[index] ?? "",
        problem: story.problem,
        action: story.action,
        result: story.result,
        numbers: story.numbers,
        photos: rules.showMedia
          ? story.photos.flatMap((photo) => {
              const item = photos.get(photo.mediaId);
              return item ? [{ url: item.url, caption: photo.caption, when: photo.when }] : [];
            })
          : [],
        sources: rules.showSources ? storySources(home, achievementId) : [],
        ...(fromHere ? {} : { fromRoleId: home.id }),
        checked: confirmed,
      });
    });
  }
  return result;
}

/** The featured story, only when it is published on its own job. */
function featuredPublishedStory(
  source: WorkMapRole[],
  shown: Array<{ id: string; stories: PublishedStory[] }>,
): { roleId: string; achievementId: string } | undefined {
  for (const role of source) {
    const index = (role.achievementStories ?? []).findIndex((story) => story?.featured === true);
    const achievementId = index >= 0 ? role.achievementIds?.[index] : undefined;
    if (!achievementId) continue;
    const published = shown.find((item) => item.id === role.id)?.stories.some((story) => story.achievementId === achievementId && !story.fromRoleId);
    if (published) return { roleId: role.id, achievementId };
  }
  return undefined;
}

function publishedLinkedEvidence(
  role: WorkMapRole,
  eventsPublished: boolean,
): PublishedLinkedEvidence[] {
  const publicEvents = new Set(
    eventsPublished
      ? role.details.events.filter((event) => event.isPublic).map((event) => event.id)
      : [],
  );
  return role.linkedEvidence
    .filter((item) => item.isPublic)
    .map(({ evidenceId: _private, ...item }) =>
      item.pin?.kind === "event" && !publicEvents.has(item.pin.id)
        ? { ...item, pin: null }
        : item,
    );
}

function publishedRoleConditions(details: WorkMapRoleDetails) {
  const detailsNormalized = normalizeWorkMapDetails(details);
  const shared: {
    growth?: string;
    departure?: string;
    schedule?: WorkMapRoleDetails["schedule"];
    team?: { department: string; size: number | null };
    promotions?: RolePromotion[];
    skillsGained?: string[];
    benefits?: string[];
    paidTimeOff?: string;
    environment?: string;
    workplaceRating?: number;
    equipment?: string[];
    uniform?: string;
    compensation?: {
      currency: string;
      period: "hourly" | "annual";
      amount: number | null;
    };
  } = {};
  if (detailsNormalized.share.growth && detailsNormalized.growth) {
    shared.growth = detailsNormalized.growth;
  }
  if (detailsNormalized.share.growth && detailsNormalized.promotions.length) {
    shared.promotions = detailsNormalized.promotions;
  }
  if (detailsNormalized.share.growth && detailsNormalized.skillsGained.length) {
    shared.skillsGained = detailsNormalized.skillsGained;
  }
  if (
    detailsNormalized.share.team &&
    (detailsNormalized.team.department || detailsNormalized.team.size)
  ) {
    shared.team = {
      department: detailsNormalized.team.department,
      size: detailsNormalized.team.size,
    };
  }
  if (detailsNormalized.share.departure && detailsNormalized.departure) {
    shared.departure = detailsNormalized.departure;
  }
  if (detailsNormalized.share.schedule) {
    shared.schedule = detailsNormalized.schedule;
  }
  if (detailsNormalized.share.benefits && detailsNormalized.benefits.length) {
    shared.benefits = detailsNormalized.benefits;
  }
  if (detailsNormalized.share.paidTimeOff && detailsNormalized.paidTimeOff) {
    shared.paidTimeOff = detailsNormalized.paidTimeOff;
  }
  if (detailsNormalized.share.environment && detailsNormalized.environment) {
    shared.environment = detailsNormalized.environment;
  }
  if (
    detailsNormalized.share.workplaceRating &&
    detailsNormalized.workplaceRating != null
  ) {
    shared.workplaceRating = detailsNormalized.workplaceRating;
  }
  if (detailsNormalized.share.equipment && detailsNormalized.equipment.length) {
    shared.equipment = detailsNormalized.equipment;
  }
  if (detailsNormalized.share.uniform && uniformLine(detailsNormalized)) {
    shared.uniform = uniformLine(detailsNormalized);
  }
  if (detailsNormalized.compensation.visibility === "public") {
    shared.compensation = {
      currency: detailsNormalized.compensation.currency,
      period: detailsNormalized.compensation.period,
      amount: detailsNormalized.compensation.amount,
    };
  }
  return shared;
}

export function attachFactsToWorkMapRole(
  role: WorkMapRole,
  facts: CareerFactVersion[],
): WorkMapRole {
  const canonical = canonicalFacts(facts);
  const roleFact = canonical.find(
    (fact) =>
      fact.subjectId === role.id &&
      fact.factType === (role.kind === "school" ? "education" : "role"),
  );
  const claims = orderClaims(
    role.achievements,
    canonical
      .filter(
        (fact) =>
          fact.factType === "achievement" && fact.subjectId === role.id,
      )
      .map(claimFromFact)
      .filter((claim) => claim.text),
  );
  return {
    ...role,
    factId: roleFact?.id ?? null,
    factVersion: roleFact?.version ?? null,
    evidenceIds: unique([
      ...(roleFact?.evidenceIds ?? []),
      ...claims.flatMap((claim) => claim.evidenceIds),
    ]),
    claims,
    achievements: role.achievements,
  };
}

export function planWorkMapRoleFactSync(input: {
  role: WorkMapRole;
  facts: CareerFactVersion[];
  evidenceId: string;
  /** Parallel to role.achievements. A blank entry uses evidenceId. */
  achievementEvidenceIds?: readonly string[];
  /** A resume retry's achievement list replaces the role's achievement claims. */
  retireMissingAchievements?: boolean;
}): ChangeOperation[] {
  if (!input.evidenceId) return [];
  const canonical = canonicalFacts(input.facts);
  const factType = input.role.kind === "school" ? "education" : "role";
  const roleFact = canonical.find(
    (fact) => fact.subjectId === input.role.id && fact.factType === factType,
  );
  const operations: ChangeOperation[] = [];
  const roleValue = {
    title: input.role.title,
    company: input.role.organization,
    organization: input.role.organization,
    location: input.role.locationLabel,
    startDate: input.role.startDate,
    endDate: input.role.endDate,
    isCurrent: input.role.isCurrent,
    description: input.role.description,
  };
  if (!roleFact) {
    operations.push({
      action: "create",
      entityType: "career-fact",
      values: {
        factType,
        subjectId: input.role.id,
        value: roleValue,
        evidenceIds: [input.evidenceId],
      },
    });
  } else if (!sameRoleValue(roleFact.value, roleValue)) {
    operations.push({
      action: "supersede",
      entityType: "career-fact",
      entityId: roleFact.id,
      values: {
        factType,
        subjectId: input.role.id,
        value: roleValue,
        evidenceIds: unique([...roleFact.evidenceIds, input.evidenceId]),
      },
    });
  }

  const existingStatements = new Set(
    canonical
      .filter(
        (fact) =>
          fact.factType === "achievement" && fact.subjectId === input.role.id,
      )
      .map((fact) => factStatement(fact).toLowerCase()),
  );
  for (const [index, raw] of input.role.achievements.entries()) {
    const statement = raw.trim();
    if (!statement || existingStatements.has(statement.toLowerCase())) continue;
    operations.push({
      action: "create",
      entityType: "career-fact",
      values: {
        factType: "achievement",
        subjectId: input.role.id,
        value: { statement },
        evidenceIds: [achievementEvidence(input, index)],
      },
    });
    existingStatements.add(statement.toLowerCase());
  }
  if (input.retireMissingAchievements) {
    const kept = new Set(
      input.role.achievements.map((line) => line.trim().toLowerCase()).filter(Boolean),
    );
    for (const fact of canonical) {
      if (fact.factType !== "achievement" || fact.subjectId !== input.role.id) continue;
      const statement = factStatement(fact).toLowerCase();
      if (!statement || kept.has(statement)) continue;
      const evidenceIds = fact.evidenceIds.length > 0 ? fact.evidenceIds : [input.evidenceId];
      operations.push({
        action: "supersede",
        entityType: "career-fact",
        entityId: fact.id,
        values: {
          factType: "achievement",
          subjectId: input.role.id,
          value: fact.value,
          evidenceIds,
          retire: true,
        },
      });
    }
  }
  return operations;
}

function achievementEvidence(
  input: { evidenceId: string; achievementEvidenceIds?: readonly string[] },
  index: number,
): string {
  const explicit = input.achievementEvidenceIds?.[index]?.trim();
  return explicit || input.evidenceId;
}

type LinkedEvidenceBacking = {
  evidenceId: string | null;
  pin: LinkedEvidence["pin"];
};

export function planLinkedEvidenceFacts(input: {
  roleId: string;
  facts: CareerFactVersion[];
  before: LinkedEvidenceBacking | null;
  after: LinkedEvidenceBacking | null;
}): ChangeOperation[] {
  const achievements = canonicalFacts(input.facts).filter(
    (fact) => fact.factType === "achievement" && fact.subjectId === input.roleId,
  );
  const backedFact = (backing: LinkedEvidenceBacking | null) => {
    if (!backing?.evidenceId || backing.pin?.kind !== "achievement") return null;
    const wanted = backing.pin.statement.toLowerCase();
    return achievements.find((fact) => factStatement(fact).toLowerCase() === wanted) ?? null;
  };
  const next = new Map<string, string[]>();
  const from = backedFact(input.before);
  if (from && input.before?.evidenceId) {
    next.set(
      from.id,
      from.evidenceIds.filter((id) => id !== input.before?.evidenceId),
    );
  }
  const to = backedFact(input.after);
  if (to && input.after?.evidenceId) {
    next.set(to.id, unique([...(next.get(to.id) ?? to.evidenceIds), input.after.evidenceId]));
  }
  const operations: ChangeOperation[] = [];
  for (const [factId, evidenceIds] of next) {
    const fact = achievements.find((item) => item.id === factId);
    if (!fact || evidenceIds.length === 0) continue;
    if (stableStringify(evidenceIds) === stableStringify(fact.evidenceIds)) continue;
    operations.push({
      action: "supersede",
      entityType: "career-fact",
      entityId: fact.id,
      values: {
        factType: "achievement",
        subjectId: input.roleId,
        value: fact.value,
        evidenceIds,
      },
    });
  }
  return operations;
}

export function planWorkMapPublicationSettings(input: {
  current: WorkMapPublicationSettings;
  next: WorkMapPublicationSettings;
}): ChangeOperation[] {
  if (stableStringify(input.current) === stableStringify(input.next)) {
    return [];
  }
  return [
    {
      action: "transition",
      entityType: "work-map-publication-settings",
      values: { from: input.current, to: input.next },
    },
  ];
}

function claimFromFact(fact: CareerFactVersion): WorkMapClaim {
  return {
    text: factStatement(fact),
    factId: fact.id,
    factVersion: fact.version,
    evidenceIds: fact.evidenceIds,
  };
}

function factStatement(fact: CareerFactVersion): string {
  const value = fact.value;
  const statement = value.statement ?? value.title ?? value.name;
  return typeof statement === "string" ? statement.trim() : "";
}

function sameRoleValue(
  current: Record<string, unknown>,
  next: Record<string, unknown>,
): boolean {
  return (
    String(current.title ?? current.role ?? "") === String(next.title) &&
    String(current.company ?? current.organization ?? "") ===
      String(next.organization) &&
    String(current.location ?? "") === String(next.location) &&
    String(current.startDate ?? current.start_date ?? "") ===
      String(next.startDate) &&
    String(current.endDate ?? current.end_date ?? "") === String(next.endDate) &&
    Boolean(current.isCurrent ?? current.is_current) === Boolean(next.isCurrent) &&
    String(current.description ?? "") === String(next.description)
  );
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function orderClaims(preferred: string[], claims: WorkMapClaim[]): WorkMapClaim[] {
  const remaining = new Map(
    claims.map((claim) => [claim.text.toLowerCase(), claim]),
  );
  const ordered: WorkMapClaim[] = [];
  for (const text of preferred) {
    const key = text.toLowerCase();
    const claim = remaining.get(key);
    if (!claim) continue;
    ordered.push(claim);
    remaining.delete(key);
  }
  ordered.push(...remaining.values());
  return ordered;
}

export function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export type PreparedWorkMapLocation = Omit<WorkMapLocation, "id">;

export type WorkMapPlace = {
  label: string;
  address: string;
  latitude: number;
  longitude: number;
};

export function prepareWorkMapLocation(
  input: Record<string, unknown>,
):
  | { ok: true; value: PreparedWorkMapLocation }
  | { ok: false; error: "coordinates-required" } {
  const latitude = parseCoordinate(input.latitude);
  const longitude = parseCoordinate(input.longitude);
  if (latitude === null || longitude === null) {
    return { ok: false, error: "coordinates-required" };
  }
  return {
    ok: true,
    value: {
      label: text(input.label) || "Work site",
      address: text(input.address),
      latitude,
      longitude,
      kind: parseLocationKind(input.kind),
      isPublic: input.isPublic === true,
    },
  };
}

export function presentWorkMapPlace(hit: {
  name?: string | null;
  displayName: string;
  latitude: number;
  longitude: number;
}): WorkMapPlace {
  const address = hit.displayName.trim();
  const named = (hit.name ?? "").trim();
  return {
    label: named || address.split(",")[0]?.trim() || "Work site",
    address,
    latitude: hit.latitude,
    longitude: hit.longitude,
  };
}

export function nominatimAddressLine(
  address: Record<string, string | undefined> | undefined,
  displayName: string,
): string {
  const street = [address?.house_number, address?.road]
    .map((part) => part?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
  const city = [
    address?.city,
    address?.town,
    address?.village,
    address?.hamlet,
    address?.municipality,
  ]
    .map((part) => part?.trim() ?? "")
    .find(Boolean);
  const iso = address?.["ISO3166-2-lvl4"] ?? "";
  const region = iso.includes("-") ? iso.slice(iso.lastIndexOf("-") + 1) : "";
  const state = /^[A-Z]{2}$/.test(region) ? region : "";
  if (!street || !city) return displayName.trim();
  return [street, city, state].filter(Boolean).join(", ");
}

function parseCoordinate(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseLocationKind(value: unknown): WorkMapLocation["kind"] {
  return value === "site" || value === "client" || value === "travel"
    ? value
    : "primary";
}

export function workSitePublicationNote(input: {
  isPublic: boolean;
  exactLocations: boolean;
}): string {
  if (!input.isPublic) return "Your page shows the city, not the pin";
  if (!input.exactLocations) return "Included. A publication uses a coarser pin.";
  return "Included";
}

export function previewRoleMark(
  locations: Array<{ isPublic: boolean }>,
): string {
  if (
    locations.length === 0 ||
    locations.every((location) => location.isPublic)
  ) {
    return "Included";
  }
  return "Your page shows the city, not the pin";
}

export function recruiterWorkMapSnapshot<
  T extends { roles: Array<{ locations: WorkMapLocation[] }> },
>(snapshot: T, exactLocations: boolean): T {
  return {
    ...snapshot,
    roles: snapshot.roles.map((role) => ({
      ...role,
      locations: role.locations
        .filter((location) => location.isPublic)
        .map((location) =>
          exactLocations
            ? location
            : {
                ...location,
                latitude: roundCoordinate(location.latitude),
                longitude: roundCoordinate(location.longitude),
              },
        ),
    })),
  };
}

function publicSitePlace(address: string, organization: string): string {
  return omitZipOnly(
    formatHistoryPlace({
      organization,
      locationLabel: "",
      locations: [{ address }],
    }),
  );
}

function publicRolePlace(role: WorkMapRole): string {
  const fromSite = role.locations
    .map((location) => publicSitePlace(location.address, role.organization))
    .find(Boolean);
  if (fromSite) return fromSite;
  return omitZipOnly(
    formatHistoryPlace({
      organization: role.organization,
      locationLabel: role.locationLabel,
      locations: [],
    }),
  );
}

function omitZipOnly(place: string): string {
  return /^[A-Z]{2}\s+\d{5}(?:-\d{4})?$/.test(place) ? "" : place;
}

function roundCoordinate(value: number): number {
  return Math.round(value * 10) / 10;
}

/** "2020-01 — 2022-03"; a lone date keeps its dash ("— 2017-01" ended, "2017-01 —" started). */
function formatSpan(startDate: string, endDate: string, current: boolean) {
  const start = startDate.slice(0, 7);
  const end = current ? "Present" : endDate.slice(0, 7);
  if (!start && !end) return "";
  if (!start) return `— ${end}`;
  if (!end) return `${start} —`;
  return `${start} — ${end}`;
}
