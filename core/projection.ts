import type { ChangeOperation } from "./governance";
import type {
  PublishedStory,
  WorkMapPublishSection,
  WorkMapSnapshot,
} from "./work-map";

export type ProjectionVisibility =
  | "public"
  | "unlisted"
  | "access-controlled"
  | "stealth"
  | "anonymous"
  | "private";

export type ProjectionDisclosure = {
  visibility: ProjectionVisibility;
  sections: WorkMapPublishSection[];
  expiresAt: string | null;
};

export type InteractiveProjection = WorkMapSnapshot;

export type ProjectionError =
  | "slug-required"
  | "sections-required"
  | "private-not-publishable";

export function buildInteractiveProjection(input: {
  snapshot: WorkMapSnapshot;
}):
  | { ok: true; value: InteractiveProjection }
  | { ok: false; error: ProjectionError } {
  if (!input.snapshot.slug) return { ok: false, error: "slug-required" };
  if (input.snapshot.sections.length === 0) {
    return { ok: false, error: "sections-required" };
  }
  return { ok: true, value: input.snapshot };
}

export function mayPublishProjection(
  projection: InteractiveProjection,
):
  | { ok: true }
  | { ok: false; error: ProjectionError } {
  return projection.visibility === "private"
    ? { ok: false, error: "private-not-publishable" }
    : { ok: true };
}

export type RelayStatus =
  | { state: "private"; publishedAt?: string; projectionId?: string }
  | { state: "unpublished" }
  | { state: "current"; publishedAt: string }
  | { state: "changed"; publishedAt: string; changes: string[]; storiesWaiting?: number };

/**
 * Where the Relay stands against the career as it is now. A ready story
 * waiting for its check isn't in what would publish yet, so it is counted on
 * its own as a change still to make, or the page would read as up to date.
 */
export function presentRelayStatus(input: {
  current: WorkMapSnapshot;
  live: { publishedAt: string; snapshot: WorkMapSnapshot | null } | null;
  storiesWaiting?: number;
}): RelayStatus {
  if (input.current.visibility === "private") {
    return input.live ? { state: "private", publishedAt: input.live.publishedAt } : { state: "private" };
  }
  if (!input.live) return { state: "unpublished" };
  const published = input.live.snapshot;
  const waiting = input.storiesWaiting ?? 0;
  const waitingLines = waiting > 0 ? [`${storyCount(waiting)} waiting for ${waiting === 1 ? "its" : "their"} check`] : [];
  const extra = waiting > 0 ? { storiesWaiting: waiting } : {};
  if (published?.sourceFingerprint === input.current.sourceFingerprint) {
    return waiting > 0
      ? { state: "changed", publishedAt: input.live.publishedAt, changes: waitingLines, ...extra }
      : { state: "current", publishedAt: input.live.publishedAt };
  }
  return {
    state: "changed",
    publishedAt: input.live.publishedAt,
    changes: [...(published ? describeRelayChanges(published, input.current) : []), ...waitingLines],
    ...extra,
  };
}

export function describeRelayChanges(
  published: WorkMapSnapshot,
  current: WorkMapSnapshot,
): string[] {
  const lines: string[] = [];
  if (
    !sameValue(published.profile, current.profile) ||
    published.targetRole !== current.targetRole
  ) {
    lines.push("Profile updated");
  }
  const before = new Map(published.roles.map((role) => [role.id, role]));
  const after = new Map(current.roles.map((role) => [role.id, role]));
  const added = current.roles.filter((role) => !before.has(role.id));
  const removed = published.roles.filter((role) => !after.has(role.id));
  const edited = current.roles.filter((role) => {
    const earlier = before.get(role.id);
    // Stories are named on their own lines below, so a role isn't "Edited" for them alone.
    return earlier != null && !sameValue(withoutStories(earlier), withoutStories(role));
  });
  lines.push(...roleLines("Added", added));
  lines.push(...roleLines("Edited", edited));
  lines.push(...roleLines("Removed", removed));
  lines.push(...storyLines(published, current));
  const skillsAdded = current.skills.filter((skill) => !published.skills.includes(skill)).length;
  const skillsRemoved = published.skills.filter((skill) => !current.skills.includes(skill)).length;
  if (skillsAdded > 0) lines.push(`Added ${count(skillsAdded, "skill")}`);
  if (skillsRemoved > 0) lines.push(`Removed ${count(skillsRemoved, "skill")}`);
  if (!sameValue(published.tools ?? [], current.tools ?? [])) lines.push("Tools updated");
  if (
    published.visibility !== current.visibility ||
    published.theme !== current.theme ||
    published.expiresAt !== current.expiresAt ||
    !sameValue(published.sections, current.sections)
  ) {
    lines.push("Publication settings changed");
  }
  return lines;
}

function withoutStories<T extends { stories?: PublishedStory[] }>(role: T): Omit<T, "stories"> {
  const { stories: _stories, ...rest } = role;
  return rest;
}

/** Each story once, by its achievement, with the jobs it shows on so "Also on" changes count. */
function storiesById(snapshot: WorkMapSnapshot): Map<string, { story: PublishedStory; shownOn: string[] }> {
  const found = new Map<string, { story: PublishedStory; shownOn: string[] }>();
  for (const role of snapshot.roles) {
    for (const story of role.stories ?? []) {
      const { fromRoleId: _from, ...same } = story;
      const entry = found.get(story.achievementId);
      if (entry) entry.shownOn.push(role.id);
      else found.set(story.achievementId, { story: same, shownOn: [role.id] });
    }
  }
  return found;
}

function storyLines(published: WorkMapSnapshot, current: WorkMapSnapshot): string[] {
  const before = storiesById(published);
  const after = storiesById(current);
  const added = [...after.keys()].filter((id) => !before.has(id)).length;
  const removed = [...before.keys()].filter((id) => !after.has(id)).length;
  const changed = [...after].filter(([id, now]) => {
    const earlier = before.get(id);
    return earlier != null && !sameValue(earlier, now);
  }).length;
  const lines: string[] = [];
  if (added > 0) lines.push(`Added ${storyCount(added)}`);
  if (changed > 0) lines.push(`Changed ${storyCount(changed)}`);
  if (removed > 0) lines.push(`Removed ${storyCount(removed)}`);
  if (!sameValue(published.featuredStory ?? null, current.featuredStory ?? null)) lines.push("Featured story changed");
  return lines;
}

function storyCount(value: number): string {
  return value === 1 ? "1 story" : `${value} stories`;
}

function roleLines(
  verb: string,
  roles: Array<{ organization: string; title: string }>,
): string[] {
  if (roles.length === 0) return [];
  if (roles.length > 2) return [`${verb} ${count(roles.length, "role")}`];
  return roles.map((role) => `${verb} ${role.organization || role.title || "a role"}`);
}

function count(value: number, noun: string): string {
  return `${value} ${noun}${value === 1 ? "" : "s"}`;
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function canViewProjection(
  projection: InteractiveProjection,
  input: { now: string; hasAccessGrant: boolean },
): boolean {
  if (projection.expiresAt && projection.expiresAt <= input.now) return false;
  if (projection.visibility === "private") return false;
  if (projection.visibility === "access-controlled") {
    return input.hasAccessGrant;
  }
  return true;
}

export function planProjectionRevoke(input: {
  projectionId: string;
  slug: string;
}): ChangeOperation {
  return {
    action: "revoke",
    entityType: "interactive-projection",
    entityId: input.projectionId,
    values: { slug: input.slug },
  };
}

export function planProjectionGrant(input: {
  projectionId: string;
  slug: string;
  expiresAt: string;
  tokenHash: string;
}): ChangeOperation {
  return {
    action: "create",
    entityType: "projection-access-grant",
    entityId: input.projectionId,
    values: {
      slug: input.slug,
      expiresAt: input.expiresAt,
      tokenHash: input.tokenHash,
    },
  };
}

/** Takes back one access link without touching the others. */
export function planProjectionGrantRevoke(input: {
  projectionId: string;
  grantId: string;
  slug: string;
  tokenHash: string;
}): ChangeOperation {
  return {
    action: "revoke",
    entityType: "projection-access-grant",
    entityId: input.grantId,
    values: { projectionId: input.projectionId, slug: input.slug, tokenHash: input.tokenHash },
  };
}

/** Takes a page offline and erases its copy here and on the relay. */
export function planProjectionRemove(input: {
  projectionId: string;
  slug: string;
}): ChangeOperation {
  return {
    action: "remove",
    entityType: "interactive-projection",
    entityId: input.projectionId,
    values: { slug: input.slug },
  };
}

export function planProjectionAccessDecision(input: {
  requestId: string;
  projectionId: string;
  slug: string;
  decision: "granted" | "declined";
}): ChangeOperation {
  return {
    action: "transition",
    entityType: "projection-access-request",
    entityId: input.requestId,
    values: { slug: input.slug, projectionId: input.projectionId, decision: input.decision },
  };
}
