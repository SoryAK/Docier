import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";

type Edit = { id: string; summary: string };
type Role = { id: string; title: string; organization: string; careerGroup: string; edits: Edit[] };

async function setup() {
  const app = createApp(openDatabase(":memory:"));
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  const roles = async () => (await send("GET", "/api/work-map")).body.roles as Role[];
  const add = async (title: string, organization: string, careerGroup: string) =>
    (await send("POST", "/api/work-map/roles", { kind: "job", title, organization, careerGroup, startDate: "2020-01-01", endDate: "2021-01-01" }))
      .body.role.id as string;
  const nurse = await add("Nurse", "Penn Medicine", "Care");
  const aide = await add("Aide", "penn medicine ", "care");
  const cook = await add("Line Cook", "Harbor Kitchen", "Food");
  return { send, roles, nurse, aide, cook };
}

describe("renaming across roles", () => {
  it("renames a group on all its roles", async () => {
    const { send, roles, nurse, aide, cook } = await setup();
    const result = await send("POST", "/api/work-map/groups/rename", { from: "Care", to: "Nursing" });
    expect(result.status).toBe(200);
    const after = await roles();
    expect(after.find((role) => role.id === nurse)!.careerGroup).toBe("Nursing");
    expect(after.find((role) => role.id === aide)!.careerGroup).toBe("Nursing");
    expect(after.find((role) => role.id === cook)!.careerGroup).toBe("Food");
    expect(after.find((role) => role.id === nurse)!.edits[0]!.summary).toMatch(/group/i);
    expect((result.body.roles as Role[]).length).toBe(3);
  });

  it("renames an organization on all its roles", async () => {
    const { send, roles, nurse, aide, cook } = await setup();
    const result = await send("POST", "/api/work-map/organizations/rename", { from: "Penn Medicine", to: "Penn Medicine Hospital" });
    expect(result.status).toBe(200);
    const after = await roles();
    expect(after.find((role) => role.id === nurse)!.organization).toBe("Penn Medicine Hospital");
    expect(after.find((role) => role.id === aide)!.organization).toBe("Penn Medicine Hospital");
    expect(after.find((role) => role.id === cook)!.organization).toBe("Harbor Kitchen");
    expect(after.find((role) => role.id === aide)!.edits.length).toBeGreaterThan(0);
  });

  it("refuses a group name already in use", async () => {
    const { send, roles, nurse } = await setup();
    const result = await send("POST", "/api/work-map/groups/rename", { from: "Care", to: "food" });
    expect(result).toEqual({ status: 400, body: { error: "name-taken" } });
    expect((await roles()).find((role) => role.id === nurse)!.careerGroup).toBe("Care");
  });

  it("says when no role has the group or organization", async () => {
    const { send } = await setup();
    expect((await send("POST", "/api/work-map/groups/rename", { from: "Retail", to: "Shops" })).status).toBe(404);
    expect((await send("POST", "/api/work-map/organizations/rename", { from: "Drexel", to: "Drexel U" })).status).toBe(404);
  });
});
