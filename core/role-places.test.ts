import { describe, expect, it } from "vitest";
import { rolesToPlace } from "./role-places";

const role = (locationLabel: string, pinned = false, workMode = "onsite") => ({
  locationLabel,
  details: { schedule: { workMode } },
  locations: pinned
    ? [{ id: "a", label: "Shop", address: "", latitude: 1, longitude: 2, kind: "primary" as const, isPublic: false }]
    : [],
});

describe("rolesToPlace", () => {
  it("picks roles with a written place and no pin", () => {
    const roles = [role("Camden, NJ"), role("Reading, PA", true), role("  ")];
    expect(rolesToPlace(roles)).toEqual([roles[0]]);
  });

  it("leaves out words that aren't places", () => {
    expect(rolesToPlace([role("Remote"), role("Hybrid - Boston"), role("Various sites")])).toEqual([]);
  });

  it("keeps place names that contain home, but not working from home", () => {
    const roles = [role("Mountain Home, ID"), role("Home"), role("Work from home"), role("Home-based")];
    expect(rolesToPlace(roles)).toEqual([roles[0]]);
  });

  it("leaves out roles set as remote or hybrid, even with a city written", () => {
    const roles = [role("Boston, MA", false, "remote"), role("Boston, MA", false, "hybrid"), role("Boston, MA")];
    expect(rolesToPlace(roles)).toEqual([roles[2]]);
  });
});
