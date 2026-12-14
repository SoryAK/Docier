import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";

type Edit = { id: string; summary: string };
type Role = { id: string; title: string; careerGroup: string; edits: Edit[] };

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
  const role = async (roleId: string) =>
    ((await send("GET", "/api/work-map")).body.roles as Role[]).find((item) => item.id === roleId)!;
  const base = { title: "Technician", organization: "Giants Direct", startDate: "2024-06-01", isCurrent: true };
  const id = (await send("POST", "/api/work-map/roles", { kind: "job", ...base })).body.role.id as string;
  return { send, role, base, id };
}

describe("a role's group", () => {
  it("adds a role with a group, tidied", async () => {
    const { send, role } = await setup();
    const created = await send("POST", "/api/work-map/roles", { kind: "job", title: "Tech", careerGroup: "  Technical " });
    expect(created.status).toBe(201);
    expect((await role(created.body.role.id)).careerGroup).toBe("Technical");
  });

  it("starts with no group", async () => {
    const { role, id } = await setup();
    expect((await role(id)).careerGroup).toBe("");
  });

  it("changes and clears the group", async () => {
    const { send, role, base, id } = await setup();
    await send("PUT", `/api/work-map/roles/${id}`, { ...base, careerGroup: "Care" });
    expect((await role(id)).careerGroup).toBe("Care");
    await send("PUT", `/api/work-map/roles/${id}`, { ...base, careerGroup: "   " });
    expect((await role(id)).careerGroup).toBe("");
  });

  it("keeps the group when a save leaves it out", async () => {
    const { send, role, base, id } = await setup();
    await send("PUT", `/api/work-map/roles/${id}`, { ...base, careerGroup: "Technical" });
    await send("PUT", `/api/work-map/roles/${id}`, { ...base, title: "Lead technician" });
    const saved = await role(id);
    expect(saved.title).toBe("Lead technician");
    expect(saved.careerGroup).toBe("Technical");
  });

  it("refuses a group over 40 characters and saves nothing", async () => {
    const { send, role, base, id } = await setup();
    const answer = await send("PUT", `/api/work-map/roles/${id}`, { ...base, title: "Changed", careerGroup: "a".repeat(41) });
    expect(answer.status).toBe(400);
    expect(answer.body.error).toBe("group-too-long");
    expect((await role(id)).title).toBe("Technician");
    const added = await send("POST", "/api/work-map/roles", { kind: "job", title: "Tech", careerGroup: "a".repeat(41) });
    expect(added.status).toBe(400);
    expect(added.body.error).toBe("group-too-long");
  });

  it("undo brings the old group back", async () => {
    const { send, role, base, id } = await setup();
    await send("PUT", `/api/work-map/roles/${id}`, { ...base, careerGroup: "Technical" });
    await send("PUT", `/api/work-map/roles/${id}`, { ...base, careerGroup: "Care" });
    const [latest] = (await role(id)).edits;
    expect(latest.summary).toMatch(/group/);
    const undone = await send("POST", `/api/work-map/roles/${id}/edits/${latest.id}/undo`);
    expect(undone.status).toBe(200);
    expect((await role(id)).careerGroup).toBe("Technical");
  });
});

describe("a database from before groups", () => {
  it("gains the column, with old roles left ungrouped", () => {
    const folder = mkdtempSync(join(tmpdir(), "docier-groups-"));
    const path = join(folder, "old.sqlite");
    try {
      const old = new DatabaseSync(path);
      old.exec(`CREATE TABLE work_history (
        id TEXT PRIMARY KEY, occupant_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
        company TEXT NOT NULL, created_at TEXT NOT NULL)`);
      old.exec(`INSERT INTO work_history VALUES ('r1', 'o1', 'job', 'Caregiver', 'Home', '2020-01-01')`);
      old.close();
      const db = openDatabase(path);
      const row = db.prepare("SELECT career_group FROM work_history WHERE id = 'r1'").get() as { career_group: string };
      expect(row.career_group).toBe("");
      db.close();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
