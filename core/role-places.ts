import type { WorkMapRole } from "./work-map";

/** Words that describe how someone works, not where. Looked up, "Remote" lands on a town in Oregon. */
const NOT_A_PLACE = /\b(remote|virtual|online|hybrid|anywhere|various|multiple|nationwide|worldwide|travel(?:l?ing)?|home)\b/i;

/** Roles with a written place and no pin, which a lookup can put on the map. */
export function rolesToPlace<T extends Pick<WorkMapRole, "locationLabel" | "locations">>(roles: T[]): T[] {
  return roles.filter((role) => {
    const place = role.locationLabel.trim();
    return role.locations.length === 0 && place !== "" && !NOT_A_PLACE.test(place);
  });
}
