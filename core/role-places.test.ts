import { describe, expect, it } from "vitest";
import { rolesToPlace } from "./role-places";

const role = (locationLabel: string, pinned = false) => ({
  locationLabel,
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
});
