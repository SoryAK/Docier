/**
 * The career page preview reads the publish copy, never the owner's records,
 * so it shows exactly what a visitor would. These turn that copy back into
 * the shapes the app's history list, timeline and map already draw.
 */
import type { CareerHistoryItem } from "./career-history";
import { EMPTY_WORK_MAP_DETAILS, type WorkMapRole, type WorkMapSnapshot } from "./work-map";

/** The publish copy, as the preview receives it. */
export type PreviewSnapshot = Omit<WorkMapSnapshot, "occupantId">;

type PreviewRole = PreviewSnapshot["roles"][number];

const MONTH = /^\d{4}-\d{2}/;

/**
 * A role's dates from its published span ("2020-01 — 2022-03", "2021-03 —
 * Present"). A span with one date is a school's end (when it was finished)
 * and any other role's start.
 */
export function previewDates(role: { span: string; kind: WorkMapRole["kind"] }): {
  startDate: string;
  endDate: string;
  isCurrent: boolean;
} {
  const parts = role.span.split(" — ").map((part) => part.trim()).filter(Boolean);
  // A current role with no start date publishes as "Present" alone.
  if (parts.length === 1 && parts[0] === "Present") return { startDate: "", endDate: "", isCurrent: true };
  if (parts.length === 1 && parts[0] !== "Present") {
    const only = MONTH.test(parts[0]!) ? parts[0]! : "";
    return role.kind === "school"
      ? { startDate: "", endDate: only, isCurrent: false }
      : { startDate: only, endDate: "", isCurrent: false };
  }
  const [start = "", end = ""] = parts;
  const isCurrent = end === "Present";
  return {
    startDate: MONTH.test(start) ? start : "",
    endDate: isCurrent || !MONTH.test(end) ? "" : end,
    isCurrent,
  };
}

/** The roles as the history list reads them. */
export function previewHistory(snapshot: PreviewSnapshot): CareerHistoryItem[] {
  return snapshot.roles.map((role) => {
    const dates = previewDates(role);
    const location = role.locations[0];
    return {
      id: role.id,
      kind: role.kind,
      title: role.title,
      organization: role.organization,
      locationLabel: role.place || location?.address || "",
      ...dates,
      locations: role.locations.map((item) => ({
        address: item.address || item.label,
        latitude: item.latitude,
        longitude: item.longitude,
      })),
    };
  });
}

/** The roles as the timeline, highlights and map read them: only what was published. */
export function previewRoles(snapshot: PreviewSnapshot): WorkMapRole[] {
  return snapshot.roles.map((role) => ({
    id: role.id,
    kind: role.kind,
    title: role.title,
    organization: role.organization,
    locationLabel: role.place || role.locations[0]?.label || role.locations[0]?.address || "",
    ...previewDates(role),
    description: role.description,
    achievements: role.achievements,
    factId: null,
    factVersion: null,
    evidenceIds: [],
    claims: [],
    locations: role.locations,
    media: role.media,
    linkedEvidence: [],
    details: structuredClone(EMPTY_WORK_MAP_DETAILS),
  }));
}

/** Equipment and stack, each named once. */
export function previewChips(role: Pick<PreviewRole, "techStack"> & { equipment?: string[] }): string[] {
  const seen = new Set<string>();
  const chips: string[] = [];
  for (const item of [...(role.equipment ?? []), ...role.techStack]) {
    const label = item.trim();
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    chips.push(label);
  }
  return chips;
}
