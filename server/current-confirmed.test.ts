import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { ensureOccupant } from "./occupant";
import { createPortableArchive, restorePortableArchive } from "./portability";

function install() {
  const uploads = mkdtempSync(join(tmpdir(), "docier-current-confirmed-"));
  const db = openDatabase(":memory:");
  const occupantId = ensureOccupant(db).id;
  const app = createApp(db, { uploadsDir: uploads });
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  return {
    send,
    backup: () => createPortableArchive(db, occupantId, uploads),
    restore: (bytes: Uint8Array) => restorePortableArchive(db, occupantId, uploads, bytes),
    close: () => {
      db.close();
      rmSync(uploads, { recursive: true, force: true });
    },
  };
}

type Site = ReturnType<typeof install>;

async function makeRole(site: Site, isCurrent = true) {
  const made = await site.send("POST", "/api/work-map/roles", {
    kind: "job",
    title: "Nursing Assistant",
    organization: "St Mary's",
    locationLabel: "Leeds",
    startDate: "2020-01-01",
    endDate: isCurrent ? "" : "2021-01-01",
    isCurrent,
  });
  return made.body.role.id as string;
}

describe("role confirmed as still current", () => {
  let source: Site;
  let target: Site;
  beforeEach(() => {
    source = install();
    target = install();
  });
  afterEach(() => {
    source.close();
    target.close();
  });

  it("remembers that a role is still current", async () => {
    const id = await makeRole(source);
    const saved = await source.send("PUT", `/api/work-map/roles/${id}/current-confirmed`, {
      date: "2026-12-14",
    });
    expect(saved.status).toBe(200);
    expect(saved.body.role.currentConfirmedAt).toBe("2026-12-14");
    const map = await source.send("GET", "/api/work-map");
    expect(map.body.roles.find((r: any) => r.id === id).currentConfirmedAt).toBe("2026-12-14");
  });

  it("asks again once cleared", async () => {
    const id = await makeRole(source);
    await source.send("PUT", `/api/work-map/roles/${id}/current-confirmed`, { date: "2026-12-14" });
    const cleared = await source.send("DELETE", `/api/work-map/roles/${id}/current-confirmed`);
    expect(cleared.status).toBe(200);
    expect(cleared.body.role.currentConfirmedAt).toBeNull();
  });

  it("forgets the confirmation when the role ends", async () => {
    const id = await makeRole(source);
    await source.send("PUT", `/api/work-map/roles/${id}/current-confirmed`, { date: "2026-12-14" });
    const ended = await source.send("PUT", `/api/work-map/roles/${id}`, {
      isCurrent: false,
      endDate: "2026-11",
    });
    expect(ended.body.role.currentConfirmedAt).toBeNull();
    const again = await source.send("PUT", `/api/work-map/roles/${id}`, {
      isCurrent: true,
      endDate: "",
    });
    expect(again.body.role.currentConfirmedAt).toBeNull();
  });

  it("forgets the confirmation when undo ends the role, and keeps it when undo leaves it current", async () => {
    const id = await makeRole(source, false);
    await source.send("PUT", `/api/work-map/roles/${id}`, { isCurrent: true, endDate: "" });
    await source.send("PUT", `/api/work-map/roles/${id}/current-confirmed`, { date: "2026-12-14" });
    await source.send("PUT", `/api/work-map/roles/${id}`, { title: "Senior Nursing Assistant" });
    const edits = async () => ((await source.send("GET", "/api/work-map")).body.roles.find((r: any) => r.id === id).edits as Array<{ id: string }>);
    const confirmed = async () => (await source.send("GET", "/api/work-map")).body.roles.find((r: any) => r.id === id).currentConfirmedAt;
    // Undoing the title change leaves the role current, so the confirmation stays.
    expect((await source.send("POST", `/api/work-map/roles/${id}/edits/${(await edits())[0]!.id}/undo`)).status).toBe(200);
    expect(await confirmed()).toBe("2026-12-14");
    // Undoing the change that made it current ends it again, so the confirmation goes.
    const opened = (await edits()).find((edit: any) => /current|end/i.test(edit.summary ?? "")) ?? (await edits())[1]!;
    expect((await source.send("POST", `/api/work-map/roles/${id}/edits/${opened.id}/undo`)).status).toBe(200);
    expect(await confirmed()).toBeNull();
  });

  it("refuses a bad date or a role that isn't current", async () => {
    const id = await makeRole(source);
    const bad = await source.send("PUT", `/api/work-map/roles/${id}/current-confirmed`, {
      date: "today",
    });
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: "date-invalid" });
    const endedId = await makeRole(source, false);
    const refused = await source.send("PUT", `/api/work-map/roles/${endedId}/current-confirmed`, {
      date: "2026-12-14",
    });
    expect(refused.status).toBe(400);
    expect(refused.body).toEqual({ error: "role-not-current" });
    const missing = await source.send("PUT", "/api/work-map/roles/nope/current-confirmed", {
      date: "2026-12-14",
    });
    expect(missing.status).toBe(404);
  });

  it("refuses an answer given to the role as it was before it ended and came back", async () => {
    const id = await makeRole(source);
    const seen = (await source.send("GET", "/api/work-map")).body.roles.find((r: any) => r.id === id).datesRevision;
    expect(typeof seen).toBe("number");
    // Elsewhere, the role ends and then is current again.
    await source.send("PUT", `/api/work-map/roles/${id}`, { isCurrent: false, endDate: "2024-02" });
    await source.send("PUT", `/api/work-map/roles/${id}`, { isCurrent: true, endDate: "" });
    const late = await source.send("PUT", `/api/work-map/roles/${id}/current-confirmed`, { date: "2026-12-14", seenRevision: seen });
    expect(late.status).toBe(409);
    expect(late.body).toEqual({ error: "role-changed" });
    const map = await source.send("GET", "/api/work-map");
    const role = map.body.roles.find((r: any) => r.id === id);
    expect(role.currentConfirmedAt).toBeNull();
    // An answer to the role as it is now is taken.
    const fresh = await source.send("PUT", `/api/work-map/roles/${id}/current-confirmed`, { date: "2026-12-14", seenRevision: role.datesRevision });
    expect(fresh.status).toBe(200);
  });

  it("moves the dates revision only when the start, end or current changes", async () => {
    const id = await makeRole(source);
    const revision = async () => (await source.send("GET", "/api/work-map")).body.roles.find((r: any) => r.id === id).datesRevision;
    const first = await revision();
    await source.send("PUT", `/api/work-map/roles/${id}`, { title: "Senior Nursing Assistant" });
    await source.send("PUT", `/api/work-map/roles/${id}/current-confirmed`, { date: "2026-12-14" });
    expect(await revision()).toBe(first);
    await source.send("PUT", `/api/work-map/roles/${id}`, { startDate: "2019-06-01" });
    expect(await revision()).toBeGreaterThan(first);
  });

  it("moves the dates revision when a backup puts a role back", async () => {
    const id = await makeRole(source);
    target.restore(source.backup());
    const revision = async () => (await target.send("GET", "/api/work-map")).body.roles.find((r: any) => r.id === id).datesRevision;
    const before = await revision();
    // Restoring the same role again replaces it, so an answer about the role as it stood before can't be taken.
    target.restore(source.backup());
    expect(await revision()).toBeGreaterThan(before);
  });

  it("comes back from a backup, and an older backup is not confirmed", async () => {
    const id = await makeRole(source);
    await source.send("PUT", `/api/work-map/roles/${id}/current-confirmed`, { date: "2026-12-14" });
    target.restore(source.backup());
    const restored = await target.send("GET", "/api/work-map");
    expect(restored.body.roles[0].currentConfirmedAt).toBe("2026-12-14");

    // Restore adds to an install, so the older backup goes into a fresh one.
    const plain = install();
    const fresh = install();
    try {
      await makeRole(plain);
      fresh.restore(plain.backup());
      const after = await fresh.send("GET", "/api/work-map");
      expect(after.body.roles).toHaveLength(1);
      expect(after.body.roles[0].currentConfirmedAt).toBeNull();
    } finally {
      plain.close();
      fresh.close();
    }
  });
});
