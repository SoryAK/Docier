import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { ensureOccupant } from "./occupant";
import { placeRoles } from "./role-places";
import {
  createWorkMapRole,
  lookupNominatimPlaces,
  PlaceLookupFailed,
  readWorkMap,
  removeWorkMapLocation,
  updateWorkMapRole,
} from "./work-map";

const camden = { label: "Camden", address: "Camden, New Jersey", latitude: 39.94, longitude: -75.12 };
const noPause = async () => {};

async function career(places: string[]) {
  const db = openDatabase(":memory:");
  const occupantId = ensureOccupant(db).id;
  for (const [index, locationLabel] of places.entries()) {
    await createWorkMapRole(db, occupantId, { kind: "job", title: "Tech", organization: `Shop ${index}`, locationLabel });
  }
  return { db, occupantId };
}

describe("placing roles", () => {
  it("looks each place up once and keeps the owner's words", async () => {
    const { db, occupantId } = await career(["Camden, NJ", "Camden, NJ", "Remote"]);
    const asked: string[] = [];
    const result = await placeRoles(db, occupantId, async (query) => (asked.push(query), camden), noPause);
    expect(asked).toEqual(["Camden, NJ"]);
    expect(result.placed).toHaveLength(2);
    const pins = readWorkMap(db, occupantId).roles.flatMap((role) => role.locations);
    expect(pins).toHaveLength(2);
    expect(pins[0]).toMatchObject({ address: "Camden, NJ", latitude: 39.94, isPublic: false });
    db.close();
  });

  it("tells a place nobody knows from a lookup that failed", async () => {
    const { db, occupantId } = await career(["Nowhere", "Camden, NJ"]);
    const result = await placeRoles(db, occupantId, async (query) => {
      if (query === "Nowhere") return null;
      throw new Error("offline");
    }, noPause);
    expect([result.placed.length, result.unknown.length, result.failed.length]).toEqual([0, 1, 1]);
    db.close();
  });

  it("doesn't bring a removed pin back just by opening Home", async () => {
    const { db, occupantId } = await career(["Camden, NJ"]);
    await placeRoles(db, occupantId, async () => camden, noPause);
    const role = readWorkMap(db, occupantId).roles[0]!;
    removeWorkMapLocation(db, occupantId, role.id, role.locations[0]!.id);
    await createApp(db, { places: { lookup: async () => camden } }).request("/api/work-map");
    expect(readWorkMap(db, occupantId).roles[0]!.locations).toEqual([]);
    db.close();
  });

  it("doesn't pin the old place on a role whose place changed during the lookup", async () => {
    const { db, occupantId } = await career(["Camden, NJ"]);
    const role = readWorkMap(db, occupantId).roles[0]!;
    const result = await placeRoles(db, occupantId, async () => {
      await updateWorkMapRole(db, occupantId, role.id, { locationLabel: "Boston, MA" });
      return camden;
    }, noPause);
    expect(result.placed).toEqual([]);
    expect(readWorkMap(db, occupantId).roles[0]!.locations).toEqual([]);
    db.close();
  });
});

describe("the place service refusing", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is a failure for a bulk lookup, not a place nobody knows", async () => {
    vi.stubGlobal("fetch", async () => new Response("slow down", { status: 429 }));
    await expect(lookupNominatimPlaces("Camden, NJ", true)).rejects.toBeInstanceOf(PlaceLookupFailed);
    await expect(lookupNominatimPlaces("Camden, NJ")).resolves.toEqual([]);
  });
});
