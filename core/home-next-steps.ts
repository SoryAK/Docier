import { formatMonthYear } from "./career-history";
import { rolesToConfirmCurrent } from "./career-timeline";
import { roleHasMapPlace } from "./home-workspace";
import { rolesToPlace } from "./role-places";
import { roleCoverPhoto, type WorkMapRole } from "./work-map";

export type HomeNextStepKind = "current" | "story" | "map" | "workplace" | "skills" | "photo" | "milestones";

export type HomeNextStep = {
  kind: HomeNextStepKind;
  label: string;
  reason: string;
  roleId: string;
  /** Looks up the roles' written places instead of opening a role. */
  place?: boolean;
};

/** A role and the place it was looked up under, so a corrected place is tried again. */
export function unknownPlaceKey(role: Pick<WorkMapRole, "id" | "locationLabel">): string {
  return `${role.id}\n${role.locationLabel.trim()}`;
}

function roleName(role: WorkMapRole): string {
  return role.organization || role.title || "this role";
}

export function homeNextSteps(roles: WorkMapRole[], unknownPlaces: string[] = []): HomeNextStep[] {
  const unsure = rolesToConfirmCurrent(roles).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const check: HomeNextStep[] =
    unsure.length > 0
      ? [
          {
            kind: "current",
            label: `Check ${unsure.length === 1 ? `${roleName(unsure[0])} is` : `${unsure.length} roles are`} still current`,
            reason: `Marked as ongoing since ${formatMonthYear(unsure[0].startDate)}.`,
            roleId: unsure[0].id,
          },
        ]
      : [];
  const newest = roles.slice().sort((a, b) => b.startDate.localeCompare(a.startDate));
  // A place stays "not found" only while it reads the same; rewriting it offers the lookup again.
  const placeable = new Set(rolesToPlace(newest).filter((role) => !unknownPlaces.includes(unknownPlaceKey(role))));
  // Most useful first: what you did, then where (it fills the map), then the detail.
  const gaps: Array<{
    kind: HomeNextStepKind;
    verb: string;
    end?: string;
    place?: boolean;
    reasonOne: string;
    reasonMany: string;
    lacks: (role: WorkMapRole) => boolean;
  }> = [
    {
      kind: "story",
      verb: "Write what you did for",
      reasonOne: "Nothing written yet about what you did there.",
      reasonMany: "Nothing written yet about what you did in these roles.",
      lacks: (role) =>
        !(
          role.details.summary.trim() ||
          role.achievements.find((line) => line.trim())?.trim() ||
          role.description.trim()
        ),
    },
    {
      kind: "map",
      verb: "Put",
      end: " on the map",
      // Their places are already written, so one click does it.
      place: true,
      reasonOne: "Its place is written down, so one click finds it.",
      reasonMany: "Their places are written down, so one click finds them.",
      lacks: (role) => placeable.has(role),
    },
    {
      kind: "workplace",
      verb: "Add a workplace to",
      reasonOne: "Without a workplace it isn't on your map.",
      reasonMany: "Without a workplace they aren't on your map.",
      lacks: (role) => !roleHasMapPlace(role) && !placeable.has(role),
    },
    {
      kind: "skills",
      verb: "Add skills to",
      reasonOne: "No skills listed yet.",
      reasonMany: "No skills listed yet.",
      lacks: (role) => role.details.skills.length === 0,
    },
    {
      kind: "photo",
      verb: "Add a photo to",
      reasonOne: "No photo yet.",
      reasonMany: "No photo yet.",
      lacks: (role) => !roleCoverPhoto(role.media),
    },
    {
      kind: "milestones",
      verb: "Add milestones to",
      reasonOne: "No milestones yet, like a promotion or a first project.",
      reasonMany: "No milestones yet, like a promotion or a first project.",
      lacks: (role) => role.details.milestones.length === 0,
    },
  ];
  return [
    ...check,
    ...gaps.flatMap((gap) => {
      const lacking = newest.filter(gap.lacks);
      if (lacking.length === 0) return [];
      return [
        {
          kind: gap.kind,
          // One role is named; "1 role" makes the owner work out which.
          label: `${gap.verb} ${lacking.length === 1 ? roleName(lacking[0]) : `${lacking.length} roles`}${gap.end ?? ""}`,
          reason: lacking.length === 1 ? gap.reasonOne : gap.reasonMany,
          roleId: lacking[0].id,
          place: gap.place,
        },
      ];
    }),
  ];
}
