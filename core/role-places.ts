import type { WorkMapRole } from "./work-map";

/** Words that describe how someone works, not where. Looked up, "Remote" lands on a town in Oregon. */
const NOT_A_PLACE = /\b(remote|virtual|online|hybrid|anywhere|various|multiple|nationwide|worldwide|travel(?:l?ing)?)\b/i;
/** "Home" alone or as a way of working, but not inside a place name like Mountain Home, ID. */
const WORKS_FROM_HOME = /^\s*(?:(?:work(?:ing|ed)?\s+)?(?:from|at)\s+)?home(?:[\s-]*(?:based|office))?\s*$/i;

/** The written place, or "" when it says how someone works rather than where. */
export function placeToLookUp(label: string): string {
  const place = label.trim();
  return place !== "" && !NOT_A_PLACE.test(place) && !WORKS_FROM_HOME.test(place) ? place : "";
}

type PlaceableRole = Pick<WorkMapRole, "locationLabel" | "locations"> & {
  details?: { schedule?: { workMode?: string } };
};

/** Roles with a written place and no pin, which a lookup can put on the map. */
export function rolesToPlace<T extends PlaceableRole>(roles: T[]): T[] {
  return roles.filter(
    (role) =>
      role.locations.length === 0 &&
      // A remote or hybrid role's written city may not be where the work happened.
      (role.details?.schedule?.workMode ?? "onsite") === "onsite" &&
      placeToLookUp(role.locationLabel) !== "",
  );
}
