import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { ensureOccupant } from "./occupant";
import type { RelayProjection } from "./projections";
import { renameCareerGroup } from "./work-map";

async function setup() {
  const db = openDatabase(":memory:");
  const app = createApp(db, {});
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  const add = async (title: string, careerGroup: string) =>
    (await send("POST", "/api/work-map/roles", { kind: "job", title, organization: "Org", careerGroup, startDate: "2020-01-01", endDate: "2021-01-01" }))
      .body.role.id as string;
  const nurse = await add("Nurse", "Care");
  const cook = await add("Line Cook", "Food");
  const settings = async () => (await send("GET", "/api/work-map/settings")).body.settings as Record<string, any>;
  const shown = async () => ((await send("GET", "/api/work-map/preview")).body.snapshot.roles as Array<{ title: string }>).map((role) => role.title);
  return { db, send, nurse, cook, settings, shown };
}

describe("a group kept off the published page", () => {
  it("older settings read as no hidden groups", async () => {
    const { db, settings } = await setup();
    expect((await settings()).hiddenGroups).toEqual([]);
    db.prepare("INSERT INTO work_map_publication_settings (occupant_id, settings_json, updated_at) SELECT id, ?, 'x' FROM occupants").run(
      JSON.stringify({ slug: "sory", targetRole: "", theme: "dark", visibility: "unlisted", sections: ["history"], hideCurrentEmployer: false, showExactLocations: false, expiresAt: null, toolsOffered: true }),
    );
    expect((await settings()).hiddenGroups).toEqual([]);
  });

  it("leaves a hidden group's roles off the page", async () => {
    const { send, settings, shown } = await setup();
    const saved = await send("PUT", "/api/work-map/settings", { ...(await settings()), hiddenGroups: [" food ", "Food", 3, ""] });
    expect(saved.status).toBe(200);
    expect((await settings()).hiddenGroups).toEqual(["food"]);
    expect(await shown()).toEqual(expect.arrayContaining(["Nurse"]));
    expect(await shown()).not.toContain("Line Cook");
  });

  it("shows a role again once it leaves the hidden group", async () => {
    const { send, settings, shown, cook } = await setup();
    await send("PUT", "/api/work-map/settings", { ...(await settings()), hiddenGroups: ["food"] });
    await send("PUT", `/api/work-map/roles/${cook}`, { careerGroup: "" });
    expect(await shown()).toContain("Line Cook");
  });

  it("keeps a role hidden when its part in a hidden group's rename is undone", async () => {
    const { send, settings, shown, cook } = await setup();
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Baker", organization: "Org", careerGroup: "Food", startDate: "2020-01-01", endDate: "2021-01-01" });
    await send("PUT", "/api/work-map/settings", { ...(await settings()), hiddenGroups: ["food"] });
    expect((await send("POST", "/api/work-map/groups/rename", { from: "Food", to: "Kitchen" })).status).toBe(200);
    const role = ((await send("GET", "/api/work-map")).body.roles as any[]).find((item) => item.id === cook);
    const undone = await send("POST", `/api/work-map/roles/${cook}/edits/${role.edits[0].id}/undo`);
    expect(undone.status).toBe(200);
    const roles = (await send("GET", "/api/work-map")).body.roles as any[];
    expect(roles.find((item) => item.id === cook).careerGroup).toBe("Food");
    expect(await shown()).not.toContain("Line Cook");
    expect(await shown()).not.toContain("Baker");
    expect([...(await settings()).hiddenGroups].sort()).toEqual(["food", "kitchen"]);
  });

  it("refuses a hidden group's rename when another group took the name while it waited", async () => {
    const { db, send, settings, shown, cook, nurse } = await setup();
    await send("PUT", "/api/work-map/settings", { ...(await settings()), hiddenGroups: ["food"] });
    const occupantId = ensureOccupant(db).id;
    // The hidden group's rename waits on its settings save; the other one doesn't wait.
    const [food, care] = await Promise.allSettled([
      renameCareerGroup(db, occupantId, "Food", "Kitchen"),
      renameCareerGroup(db, occupantId, "Care", "Kitchen"),
    ]);
    expect(care.status).toBe("fulfilled");
    expect(food).toMatchObject({ status: "rejected", reason: { code: "name-taken" } });
    const roles = (await send("GET", "/api/work-map")).body.roles as any[];
    expect(roles.find((item) => item.id === cook).careerGroup).toBe("Food");
    expect(roles.find((item) => item.id === nurse).careerGroup).toBe("Kitchen");
    expect((await settings()).hiddenGroups).toEqual(["food"]);
    expect(await shown()).toContain("Nurse");
    expect(await shown()).not.toContain("Line Cook");
  });

  it("keeps a group hidden meanwhile when a refused rename puts its own change back", async () => {
    const { db, send, settings, shown } = await setup();
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Clerk", organization: "Org", careerGroup: "Office", startDate: "2020-01-01", endDate: "2021-01-01" });
    await send("PUT", "/api/work-map/settings", { ...(await settings()), hiddenGroups: ["food"] });
    const occupantId = ensureOccupant(db).id;
    // Once the rename's settings save lands, the occupant hides Office too.
    db.exec(`CREATE TEMP TRIGGER hide_office AFTER UPDATE ON work_map_publication_settings
      WHEN new.settings_json LIKE '%kitchen%' AND new.settings_json NOT LIKE '%office%'
      BEGIN
        UPDATE work_map_publication_settings
           SET settings_json = json_set(settings_json, '$.hiddenGroups', json_insert(json_extract(settings_json, '$.hiddenGroups'), '$[#]', 'office'))
         WHERE occupant_id = new.occupant_id;
      END`);
    const [food] = await Promise.allSettled([
      renameCareerGroup(db, occupantId, "Food", "Kitchen"),
      renameCareerGroup(db, occupantId, "Care", "Kitchen"),
    ]);
    db.exec("DROP TRIGGER hide_office");
    expect(food).toMatchObject({ status: "rejected", reason: { code: "name-taken" } });
    expect([...(await settings()).hiddenGroups].sort()).toEqual(["food", "office"]);
    expect(await shown()).not.toContain("Clerk");
    expect(await shown()).toContain("Nurse");
  });

  it("keeps the new name hidden when a failed rename takes its key back after a retry relied on it", async () => {
    const { db, send, settings, shown } = await setup();
    const occupantId = ensureOccupant(db).id;
    await send("PUT", "/api/work-map/settings", { ...(await settings()), hiddenGroups: ["food"] });
    // The first try's roles save fails after its settings save has added "kitchen".
    db.exec(`CREATE TEMP TRIGGER fail_rename BEFORE UPDATE OF career_group ON work_history
      BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    const first = renameCareerGroup(db, occupantId, "Food", "Kitchen").then(
      () => "saved",
      () => "failed",
    );
    const hasKitchen = () => (db.prepare("SELECT settings_json FROM work_map_publication_settings").get() as { settings_json: string }).settings_json.includes("kitchen");
    while (!hasKitchen()) await new Promise((resolve) => setImmediate(resolve));
    // The first try is now taking its key back. The retry finds "kitchen" hidden and moves the roles.
    db.exec("DROP TRIGGER fail_rename");
    const retry = renameCareerGroup(db, occupantId, "Food", "Kitchen");
    expect(await first).toBe("failed");
    await retry;
    expect((await settings()).hiddenGroups).toContain("kitchen");
    expect(await shown()).not.toContain("Line Cook");
  });

  it("keeps a renamed group hidden", async () => {
    const { send, settings, shown } = await setup();
    await send("PUT", "/api/work-map/settings", { ...(await settings()), hiddenGroups: ["food"] });
    expect((await send("POST", "/api/work-map/groups/rename", { from: "Food", to: "Kitchen" })).status).toBe(200);
    expect((await settings()).hiddenGroups).toEqual(["food", "kitchen"]);
    expect(await shown()).not.toContain("Line Cook");
  });
});

describe("a page prepared before the owner changed what it leaves out", () => {
  it("isn't sent when a group was hidden after it was prepared", async () => {
    const publish = vi.fn(async (_projection: RelayProjection) => undefined);
    const db = openDatabase(":memory:");
    const app = createApp(db, { relay: { publish, revoke: vi.fn(async () => undefined) } });
    const send = async (method: string, path: string, body?: unknown) => {
      const response = await app.request(path, {
        method,
        headers: { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: (await response.json()) as Record<string, any> };
    };
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Line Cook", organization: "Org", careerGroup: "Food", startDate: "2020-01-01", endDate: "2021-01-01" });
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Nurse", organization: "Org", careerGroup: "Care", startDate: "2020-01-01", endDate: "2021-01-01" });
    const prepared = await send("POST", "/api/projections", {});
    expect(prepared.status).toBe(201);
    const settings = (await send("GET", "/api/work-map/settings")).body.settings;
    expect((await send("PUT", "/api/work-map/settings", { ...settings, hiddenGroups: ["food"] })).status).toBe(200);
    const published = await send("POST", `/api/projections/${prepared.body.projection.id}/publish`);
    expect(published).toMatchObject({ status: 400, body: { error: "projection-stale" } });
    expect(publish).not.toHaveBeenCalled();
    // Prepared again under the current settings, it goes without the hidden group.
    const again = await send("POST", "/api/projections", {});
    expect((await send("POST", `/api/projections/${again.body.projection.id}/publish`)).status).toBe(201);
    const sent = JSON.stringify(publish.mock.calls[0]![0]);
    expect(sent).toContain("Nurse");
    expect(sent).not.toContain("Line Cook");
  });
});
