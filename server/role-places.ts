import type { DatabaseSync } from "node:sqlite";
import { rolesToPlace } from "../core/role-places";
import type { WorkMapPlace } from "../core/work-map";
import { addWorkMapLocation, readWorkMap } from "./work-map";

export type PlacedRoles = {
  placed: string[];
  /** The lookup answered and knows no such place. */
  unknown: string[];
  /** The lookup couldn't be reached, so these can be tried again. */
  failed: string[];
};

/**
 * Puts each role that has a written place and no pin on the map. Asked for by the
 * owner, never on its own, so a pin they removed doesn't come back by itself.
 */
export async function placeRoles(
  db: DatabaseSync,
  occupantId: string,
  lookup: (query: string) => Promise<WorkMapPlace | null>,
  /** OpenStreetMap allows one lookup a second. */
  pause: () => Promise<void> = () => new Promise((done) => setTimeout(done, 1100)),
): Promise<PlacedRoles> {
  const byPlace = new Map<string, string[]>();
  for (const role of rolesToPlace(readWorkMap(db, occupantId).roles)) {
    const place = role.locationLabel.trim();
    byPlace.set(place, [...(byPlace.get(place) ?? []), role.id]);
  }
  const result: PlacedRoles = { placed: [], unknown: [], failed: [] };
  let first = true;
  for (const [place, ids] of byPlace) {
    if (!first) await pause();
    first = false;
    let found: WorkMapPlace | null;
    try {
      found = await lookup(place);
    } catch {
      result.failed.push(...ids);
      continue;
    }
    if (!found) {
      result.unknown.push(...ids);
      continue;
    }
    // Read again: a role may have been pinned or removed while the lookups ran.
    const open = new Map(rolesToPlace(readWorkMap(db, occupantId).roles).map((role) => [role.id, role]));
    for (const id of ids) {
      const role = open.get(id);
      // Skip a role whose place was rewritten during the lookup; the next request looks up the new one.
      if (!role || role.locationLabel.trim() !== place) continue;
      addWorkMapLocation(db, occupantId, id, {
        kind: "primary",
        label: role.organization || found.label,
        // The owner's own words, so the role still reads the way they wrote it.
        address: place,
        latitude: found.latitude,
        longitude: found.longitude,
      });
      result.placed.push(id);
    }
  }
  return result;
}
