import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { ensureOccupant } from "./occupant";
import { createPortableArchive, restorePortableArchive } from "./portability";

function install(uploadsDir?: string) {
  const db = openDatabase(":memory:");
  const app = createApp(db, uploadsDir ? { uploadsDir } : undefined);
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  return { db, send };
}

async function setup() {
  const { db, send } = install();
  const addRole = async (title: string, organization: string, isCurrent = true) =>
    (
      await send("POST", "/api/work-map/roles", {
        kind: "job",
        title,
        organization,
        startDate: "2022-03-01",
        ...(isCurrent ? { isCurrent: true } : {}),
      })
    ).body.role.id as string;
  const id = await addRole("Nurse", "Penn Medicine");
  await send("PUT", `/api/work-map/roles/${id}/work-setup`, {
    shifts: [{ name: "Night", start: "19:00", end: "07:00" }],
  });
  const shift = (extra: Record<string, unknown> = {}) => ({
    day: "2026-12-15",
    start: "19:00",
    end: "07:00",
    name: "Night",
    note: "",
    ...extra,
  });
  const list = async () => (await send("GET", "/api/shifts")).body as { shifts: any[]; roles: any[] };
  return { db, send, id, addRole, shift, list };
}

describe("work shifts", () => {
  it("adds a shift and lists it with its role", async () => {
    const { send, id, shift, list } = await setup();
    const added = await send("POST", `/api/roles/${id}/shifts`, shift());
    expect(added.status).toBe(201);
    expect(added.body.shifts).toHaveLength(1);
    expect(added.body.shifts[0].series_id).toBeNull();
    const { shifts, roles } = await list();
    expect(shifts).toHaveLength(1);
    expect(shifts[0]).toMatchObject({
      role_id: id,
      day: "2026-12-15",
      start: "19:00",
      end: "07:00",
      name: "Night",
      role_title: "Nurse",
      organization: "Penn Medicine",
      role_current: true,
      series_size: 1,
      series_id: null,
    });
    expect(roles[0].namedShifts).toEqual([{ id: expect.any(String), name: "Night", start: "19:00", end: "07:00" }]);
  });

  it("repeats weekly into one series", async () => {
    const { send, id, shift, list } = await setup();
    const added = await send("POST", `/api/roles/${id}/shifts`, shift({ repeatUntil: "2026-12-29" }));
    expect(added.body.shifts.map((s: any) => s.day)).toEqual(["2026-12-15", "2026-12-22", "2026-12-29"]);
    const { shifts } = await list();
    expect(new Set(shifts.map((s) => s.series_id)).size).toBe(1);
    expect(shifts[0].series_id).not.toBeNull();
    expect(shifts.map((s) => s.series_size)).toEqual([3, 3, 3]);
  });

  it("changes one shift of a series", async () => {
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatUntil: "2026-12-29" }));
    const before = (await list()).shifts;
    const middle = before[1];
    const changed = await send("PUT", `/api/shifts/${middle.id}`, {
      roleId: id,
      day: middle.day,
      start: "18:00",
      end: middle.end,
      name: middle.name,
      note: middle.note,
    });
    expect(changed.status).toBe(200);
    expect(changed.body.shift).toMatchObject({ id: middle.id, start: "18:00", series_id: middle.series_id });
    expect((await list()).shifts.map((s) => s.start)).toEqual(["19:00", "18:00", "19:00"]);
  });

  it("moving a shift to another role takes it out of its series", async () => {
    const { send, id, addRole, shift, list } = await setup();
    const other = await addRole("Medic", "Red Cross");
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatUntil: "2026-12-29" }));
    const [first, middle] = (await list()).shifts;
    const moved = await send("PUT", `/api/shifts/${middle.id}`, {
      roleId: other,
      day: middle.day,
      start: middle.start,
      end: middle.end,
      name: middle.name,
      note: middle.note,
    });
    expect(moved.body.shift).toMatchObject({ role_id: other, series_id: null, series_size: 1 });
    const after = (await list()).shifts;
    expect(after.filter((s) => s.role_id === id).map((s) => s.series_size)).toEqual([2, 2]);
    const removed = await send("DELETE", `/api/shifts/${first.id}?scope=following`, undefined);
    expect(removed.body).toEqual({ ok: true, removed: 2 });
    const left = (await list()).shifts;
    expect(left.map((s) => s.id)).toEqual([middle.id]);
  });

  it("moving a shift onto a role that isn't current keeps it and lists that role", async () => {
    const { send, id, addRole, shift, list } = await setup();
    const past = await addRole("Intern", "Acme", false);
    await send("POST", `/api/roles/${id}/shifts`, shift());
    const [one] = (await list()).shifts;
    const moved = await send("PUT", `/api/shifts/${one.id}`, {
      roleId: past, day: one.day, start: one.start, end: one.end, name: one.name, note: one.note,
    });
    expect(moved.status).toBe(200);
    expect(moved.body.shift.role_id).toBe(past);
    const after = await list();
    expect(after.shifts[0].role_id).toBe(past);
    expect(after.roles.map((r) => r.id)).toContain(past);
  });

  it("removes this and the later ones from the middle", async () => {
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatUntil: "2026-12-29" }));
    await send("POST", `/api/roles/${id}/shifts`, shift({ day: "2026-12-22", name: "Single" }));
    const all = (await list()).shifts;
    const target = all.find((s) => s.day === "2026-12-22" && s.series_id)!;
    const removed = await send("DELETE", `/api/shifts/${target.id}?scope=following`);
    expect(removed.body).toEqual({ ok: true, removed: 2 });
    const left = (await list()).shifts;
    expect(left.map((s) => `${s.day}:${s.name}`)).toEqual(["2026-12-15:Night", "2026-12-22:Single"]);

    const single = left.find((s) => s.name === "Single")!;
    const one = await send("DELETE", `/api/shifts/${single.id}?scope=following`);
    expect(one.body).toEqual({ ok: true, removed: 1 });
    expect((await list()).shifts).toHaveLength(1);
  });

  it("removes only one shift by default", async () => {
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatUntil: "2026-12-29" }));
    const [first] = (await list()).shifts;
    expect((await send("DELETE", `/api/shifts/${first.id}?scope=one`)).body).toEqual({ ok: true, removed: 1 });
    expect((await list()).shifts).toHaveLength(2);
  });

  it("refuses what can't be a shift", async () => {
    const { send, id, addRole, shift, list } = await setup();
    expect(await send("POST", `/api/roles/${id}/shifts`, shift({ end: "19:00" }))).toEqual({
      status: 400,
      body: { error: "shift-time-invalid" },
    });
    expect(await send("POST", `/api/roles/${id}/shifts`, shift({ repeatUntil: "2027-12-16" }))).toEqual({
      status: 400,
      body: { error: "shift-repeat-invalid" },
    });
    expect(await send("POST", `/api/roles/${id}/shifts`, shift({ day: "0026-12-15", repeatUntil: "0027-01-05" }))).toEqual({
      status: 400,
      body: { error: "shift-day-invalid" },
    });
    expect((await list()).shifts).toHaveLength(0);
    expect(await send("POST", `/api/roles/nope/shifts`, shift())).toEqual({ status: 404, body: { error: "not-found" } });
    const past = await addRole("Intern", "Acme", false);
    expect(await send("POST", `/api/roles/${past}/shifts`, shift())).toEqual({
      status: 404,
      body: { error: "role-not-current" },
    });
    const body = { roleId: id, day: "2026-12-15", start: "19:00", end: "07:00", name: "", note: "" };
    expect(await send("PUT", "/api/shifts/nope", body)).toEqual({ status: 404, body: { error: "not-found" } });
    expect(await send("DELETE", "/api/shifts/nope")).toEqual({ status: 404, body: { error: "not-found" } });
    await send("POST", `/api/roles/${id}/shifts`, shift());
    const [{ id: shiftId }] = (await list()).shifts;
    expect(await send("PUT", `/api/shifts/${shiftId}`, { ...body, roleId: "nope" })).toEqual({
      status: 404,
      body: { error: "not-found" },
    });
  });

  it("removing a role removes its shifts", async () => {
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatUntil: "2026-12-22" }));
    await send("DELETE", `/api/work-map/roles/${id}`);
    expect((await list()).shifts).toEqual([]);
  });

  it("a backup keeps shifts", async () => {
    const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
    try {
      const source = install(uploads);
      const occupantId = ensureOccupant(source.db).id;
      const roleId = (
        await source.send("POST", "/api/work-map/roles", {
          kind: "job",
          title: "Nurse",
          organization: "Penn Medicine",
          startDate: "2022-03-01",
          isCurrent: true,
        })
      ).body.role.id;
      await source.send("POST", `/api/roles/${roleId}/shifts`, {
        day: "2026-12-15",
        start: "19:00",
        end: "07:00",
        name: "Night",
        note: "kept",
      });
      const expected = (await source.send("GET", "/api/shifts")).body.shifts;
      const bytes = createPortableArchive(source.db, occupantId, uploads);
      const target = install(uploads);
      restorePortableArchive(target.db, ensureOccupant(target.db).id, uploads, bytes);
      const restored = (await target.send("GET", "/api/shifts")).body.shifts;
      expect(restored).toHaveLength(1);
      expect(restored).toEqual(expected);
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });

  it("shifts stay private", async () => {
    const { send, id, shift } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ note: "Night shift note" }));
    const map = await send("GET", "/api/work-map");
    expect(JSON.stringify(map.body)).not.toContain("Night shift note");
  });
});

describe("counting a repeat's shifts", () => {
  it("looks a series up by its own index, not by scanning every shift", () => {
    const db = openDatabase(":memory:");
    const plan = db
      .prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM role_shifts x WHERE x.occupant_id = ? AND x.series_id = ?")
      .all("occupant", "series") as Array<{ detail: string }>;
    expect(plan.map((step) => step.detail).join(" ")).toMatch(/USING (COVERING )?INDEX role_shifts_by_series/);
    db.close();
  });
});

describe("a repeat with no end date", () => {
  afterEach(() => vi.useRealTimers());

  function at(day: string) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${day}T12:00:00`));
  }

  it("fills a year of weeks ahead", async () => {
    at("2026-12-16");
    const { send, id, shift } = await setup();
    const added = await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
    expect(added.status).toBe(201);
    const days = added.body.shifts.map((s: any) => s.day);
    expect(days[0]).toBe("2026-12-15");
    expect(days.at(-1)).toBe("2027-12-14");
    expect(new Set(added.body.shifts.map((s: any) => s.series_id)).size).toBe(1);
  });

  it("keeps filling a year ahead as time passes", async () => {
    at("2026-12-16");
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
    at("2027-03-17");
    const { shifts } = await list();
    expect(shifts.at(-1).day).toBe("2028-03-14");
    expect(new Set(shifts.map((s) => s.series_id)).size).toBe(1);
    expect(shifts.at(-1).name).toBe("Night");
  });

  it("removing this and the later ones ends it", async () => {
    at("2026-12-16");
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
    const target = (await list()).shifts.find((s) => s.day === "2027-01-05")!;
    await send("DELETE", `/api/shifts/${target.id}?scope=following`);
    at("2027-06-16");
    expect((await list()).shifts.map((s) => s.day)).toEqual(["2026-12-15", "2026-12-22", "2026-12-29"]);
  });

  it("a week removed on its own stays removed", async () => {
    at("2026-12-16");
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
    const last = (await list()).shifts.at(-1)!;
    await send("DELETE", `/api/shifts/${last.id}?scope=one`);
    expect((await list()).shifts.some((s) => s.day === last.day)).toBe(false);
  });

  it("a change to the latest week stays on that week and new weeks keep the repeat's times", async () => {
    at("2026-12-16");
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true, note: "Ward 4" }));
    const last = (await list()).shifts.at(-1)!;
    expect(last.day).toBe("2027-12-14");
    const changed = await send("PUT", `/api/shifts/${last.id}`, { start: "18:00", name: "Late", note: "Covering" });
    expect(changed.status).toBe(200);
    at("2026-12-23");
    const { shifts } = await list();
    const added = shifts.find((s) => s.day === "2027-12-21")!;
    expect(added).toMatchObject({ start: "19:00", end: "07:00", name: "Night", note: "Ward 4" });
    expect(shifts.find((s) => s.day === "2027-12-14")).toMatchObject({ start: "18:00", name: "Late", note: "Covering" });
  });

  it("ends when its only week so far is removed on its own, since no week is left to stop it from", async () => {
    at("2026-12-16");
    const { db, send, id, shift, list } = await setup();
    const added = await send("POST", `/api/roles/${id}/shifts`, shift({ day: "2027-12-21", repeatOpen: true }));
    expect(added.body.shifts.map((s: any) => s.day)).toEqual(["2027-12-21"]);
    await send("DELETE", `/api/shifts/${added.body.shifts[0].id}?scope=one`);
    expect(db.prepare("SELECT COUNT(*) AS n FROM role_shift_repeats").get()).toEqual({ n: 0 });
    at("2027-01-06");
    expect((await list()).shifts).toEqual([]);
  });

  it("can be ended from its only week, which says it never ends", async () => {
    at("2026-12-16");
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ day: "2027-12-21", repeatOpen: true }));
    await send("POST", `/api/roles/${id}/shifts`, shift({ day: "2027-12-22", repeatUntil: "2027-12-29" }));
    const [only, dated] = (await list()).shifts;
    expect(only).toMatchObject({ day: "2027-12-21", series_size: 1, repeat_open: true });
    expect(dated).toMatchObject({ day: "2027-12-22", repeat_open: false });
    const removed = await send("DELETE", `/api/shifts/${only.id}?scope=following`);
    expect(removed.body).toEqual({ ok: true, removed: 1 });
    at("2027-01-06");
    expect((await list()).shifts.map((s) => s.day)).toEqual(["2027-12-22", "2027-12-29"]);
  });

  it("ends when its only week so far moves to another role, since no week is left to stop it from", async () => {
    at("2026-12-16");
    const { db, send, id, addRole, shift, list } = await setup();
    const other = await addRole("Medic", "Red Cross");
    const added = await send("POST", `/api/roles/${id}/shifts`, shift({ day: "2027-12-21", repeatOpen: true }));
    await send("PUT", `/api/shifts/${added.body.shifts[0].id}`, { roleId: other });
    expect(db.prepare("SELECT COUNT(*) AS n FROM role_shift_repeats").get()).toEqual({ n: 0 });
    at("2026-12-30");
    const { shifts } = await list();
    expect(shifts.map((s) => [s.day, s.role_id])).toEqual([["2027-12-21", other]]);
  });

  it("keeps going when one of several weeks moves to another role", async () => {
    at("2026-12-16");
    const { db, send, id, addRole, shift, list } = await setup();
    const other = await addRole("Medic", "Red Cross");
    const added = await send("POST", `/api/roles/${id}/shifts`, shift({ day: "2027-12-14", repeatOpen: true }));
    expect(added.body.shifts).toHaveLength(1);
    at("2026-12-23");
    const first = (await list()).shifts.find((s) => s.day === "2027-12-14")!;
    await send("PUT", `/api/shifts/${first.id}`, { roleId: other });
    expect(db.prepare("SELECT COUNT(*) AS n FROM role_shift_repeats").get()).toEqual({ n: 1 });
  });

  it("restoring an older backup after it filled further keeps each week once", async () => {
    at("2026-12-16");
    const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
    try {
      const { db, send, id, shift, list } = await setup();
      await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
      const occupantId = ensureOccupant(db).id;
      const older = createPortableArchive(db, occupantId, uploads);
      at("2026-12-23");
      expect((await list()).shifts.filter((s) => s.day === "2027-12-21")).toHaveLength(1);
      restorePortableArchive(db, occupantId, uploads, older);
      expect(db.prepare("SELECT through FROM role_shift_repeats").get()).toEqual({ through: "2027-12-21" });
      const days = (await list()).shifts.map((s) => s.day);
      expect(days.filter((d) => d === "2027-12-21")).toHaveLength(1);
      expect(new Set(days).size).toBe(days.length);
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });

  it("a backup whose weeks run past its repeat's mark doesn't add those weeks again", async () => {
    at("2026-12-16");
    const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
    try {
      const { db, send, id, shift, list } = await setup();
      await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
      at("2026-12-23");
      await list();
      db.prepare("UPDATE role_shift_repeats SET through = '2027-12-14'").run();
      const bytes = createPortableArchive(db, ensureOccupant(db).id, uploads);
      const target = install(uploads);
      restorePortableArchive(target.db, ensureOccupant(target.db).id, uploads, bytes);
      const days = ((await target.send("GET", "/api/shifts")).body.shifts as any[]).map((s) => s.day);
      expect(days.filter((d) => d === "2027-12-21")).toHaveLength(1);
      expect(new Set(days).size).toBe(days.length);
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });

  it("a backup keeps it going", async () => {
    at("2026-12-16");
    const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
    try {
      const { db, send, id, shift } = await setup();
      await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
      const bytes = createPortableArchive(db, ensureOccupant(db).id, uploads);
      const target = install(uploads);
      restorePortableArchive(target.db, ensureOccupant(target.db).id, uploads, bytes);
      at("2026-12-23");
      const restored = (await target.send("GET", "/api/shifts")).body.shifts as any[];
      expect(restored.at(-1).day).toBe("2027-12-21");
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });

  it("keeps its weekday after a restore when one week was moved to a later day", async () => {
    at("2026-12-16");
    const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
    try {
      const { db, send, id, shift, list } = await setup();
      await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
      const last = (await list()).shifts.find((s) => s.day === "2027-12-14")!;
      await send("PUT", `/api/shifts/${last.id}`, { day: "2027-12-15" });
      const backup = createPortableArchive(db, ensureOccupant(db).id, uploads);
      const target = install(uploads);
      restorePortableArchive(target.db, ensureOccupant(target.db).id, uploads, backup);
      at("2026-12-23");
      const days = ((await target.send("GET", "/api/shifts")).body.shifts as any[]).map((s) => s.day);
      expect(days).toContain("2027-12-21");
      expect(days).not.toContain("2027-12-22");
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });

  describe("with a week moved onto another week's day", () => {
    async function moved(extra: Record<string, unknown> = {}) {
      at("2026-12-16");
      const source = await setup();
      await source.send("POST", `/api/roles/${source.id}/shifts`, source.shift({ repeatOpen: true }));
      const week = (await source.list()).shifts.find((s) => s.day === "2026-12-22")!;
      await source.send("PUT", `/api/shifts/${week.id}`, { day: "2026-12-29", ...extra });
      const before = (await source.list()).shifts;
      expect(before.filter((s) => s.day === "2026-12-29")).toHaveLength(2);
      return { source, before };
    }

    it("keeps both weeks on that day when restored into a new install", async () => {
      const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
      try {
        const { source, before } = await moved();
        const target = install(uploads);
        restorePortableArchive(target.db, ensureOccupant(target.db).id, uploads, createPortableArchive(source.db, ensureOccupant(source.db).id, uploads));
        const restored = (await target.send("GET", "/api/shifts")).body.shifts as any[];
        expect(restored.map((s) => s.id).sort()).toEqual(before.map((s) => s.id).sort());
      } finally {
        rmSync(uploads, { recursive: true, force: true });
      }
    });

    it("keeps both weeks on that day when restored into the install that made the backup", async () => {
      const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
      try {
        const { source, before } = await moved({ note: "Swapped" });
        restorePortableArchive(source.db, ensureOccupant(source.db).id, uploads, createPortableArchive(source.db, ensureOccupant(source.db).id, uploads));
        const restored = (await source.list()).shifts;
        expect(restored.map((s) => s.id).sort()).toEqual(before.map((s) => s.id).sort());
      } finally {
        rmSync(uploads, { recursive: true, force: true });
      }
    });
  });

  it("still adds a later week's own day when a changed week was moved onto it", async () => {
    at("2026-12-16");
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
    const week = (await list()).shifts.find((s) => s.day === "2026-12-22")!;
    await send("PUT", `/api/shifts/${week.id}`, { day: "2027-12-21", note: "Swapped" });
    at("2026-12-23");
    const there = (await list()).shifts.filter((s) => s.day === "2027-12-21");
    expect(there.map((s) => s.note).sort()).toEqual(["", "Swapped"]);
  });

  it("still adds a later week's own day when a week was moved onto it by its date alone", async () => {
    at("2026-12-16");
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
    const week = (await list()).shifts.find((s) => s.day === "2026-12-22")!;
    await send("PUT", `/api/shifts/${week.id}`, { day: "2027-12-21" });
    at("2026-12-23");
    const there = (await list()).shifts.filter((s) => s.day === "2027-12-21");
    expect(there).toHaveLength(2);
    expect(there.map((s) => s.id)).toContain(week.id);
  });

  it("a backup from before each week said which repeat day it fills still adds no week twice", async () => {
    const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
    try {
      at("2026-12-16");
      const source = await setup();
      await source.send("POST", `/api/roles/${source.id}/shifts`, source.shift({ repeatOpen: true }));
      const archive = createPortableArchive(source.db, ensureOccupant(source.db).id, uploads);
      // A backup from before each week said which repeat day it fills.
      const files = unzipSync(archive);
      const data = JSON.parse(strFromU8(files["data.json"]));
      for (const row of data.tables.role_shifts) delete row.slot_day;
      const dataBytes = strToU8(JSON.stringify(data));
      const manifest = JSON.parse(strFromU8(files["manifest.json"]));
      manifest.checksums["data.json"] = createHash("sha256").update(dataBytes).digest("hex");
      const older = zipSync({ "manifest.json": strToU8(JSON.stringify(manifest)), "data.json": dataBytes });
      const target = install(uploads);
      restorePortableArchive(target.db, ensureOccupant(target.db).id, uploads, older);
      const filled = target.db.prepare("SELECT COUNT(*) AS n FROM role_shifts WHERE slot_day = day").get() as { n: number };
      expect(filled.n).toBe(data.tables.role_shifts.length);
      at("2026-12-23");
      const days = ((await target.send("GET", "/api/shifts")).body.shifts as any[]).map((s) => s.day);
      expect(new Set(days).size).toBe(days.length);
      expect(days).toContain("2027-12-21");
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });

  describe("restored between two installs that each filled the same week", () => {
    async function twoInstalls(uploads: string) {
      at("2026-12-16");
      const here = await setup();
      await here.send("POST", `/api/roles/${here.id}/shifts`, here.shift({ repeatOpen: true }));
      const there = install(uploads);
      restorePortableArchive(there.db, ensureOccupant(there.db).id, uploads, createPortableArchive(here.db, ensureOccupant(here.db).id, uploads));
      at("2026-12-23");
      const weekHere = (await here.list()).shifts.find((s) => s.day === "2027-12-21")!;
      const weekThere = ((await there.send("GET", "/api/shifts")).body.shifts as any[]).find((s) => s.day === "2027-12-21")!;
      expect(weekThere.id).not.toBe(weekHere.id);
      const restoreThere = () =>
        restorePortableArchive(here.db, ensureOccupant(here.db).id, uploads, createPortableArchive(there.db, ensureOccupant(there.db).id, uploads));
      const week = async () => (await here.list()).shifts.filter((s) => s.day === "2027-12-21");
      return { here, there, weekHere, weekThere, restoreThere, week };
    }

    it("keeps that week once", async () => {
      const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
      try {
        const { restoreThere, week, here } = await twoInstalls(uploads);
        restoreThere();
        expect(await week()).toHaveLength(1);
        const days = (await here.list()).shifts.map((s) => s.day);
        expect(new Set(days).size).toBe(days.length);
      } finally {
        rmSync(uploads, { recursive: true, force: true });
      }
    });

    it("keeps the copy changed in the backup in place of the untouched one here", async () => {
      const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
      try {
        const { there, weekThere, restoreThere, week } = await twoInstalls(uploads);
        await there.send("PUT", `/api/shifts/${weekThere.id}`, { start: "18:00", note: "Covering" });
        restoreThere();
        expect(await week()).toEqual([expect.objectContaining({ id: weekThere.id, start: "18:00", note: "Covering" })]);
      } finally {
        rmSync(uploads, { recursive: true, force: true });
      }
    });

    it("keeps the copy changed here over the untouched one in the backup", async () => {
      const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
      try {
        const { here, weekHere, restoreThere, week } = await twoInstalls(uploads);
        await here.send("PUT", `/api/shifts/${weekHere.id}`, { note: "Swapped" });
        restoreThere();
        expect(await week()).toEqual([expect.objectContaining({ id: weekHere.id, note: "Swapped" })]);
      } finally {
        rmSync(uploads, { recursive: true, force: true });
      }
    });

    it("keeps both when each was changed its own way, so neither change is lost", async () => {
      const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
      try {
        const { here, there, weekHere, weekThere, restoreThere, week } = await twoInstalls(uploads);
        await here.send("PUT", `/api/shifts/${weekHere.id}`, { note: "Swapped" });
        await there.send("PUT", `/api/shifts/${weekThere.id}`, { note: "Covering" });
        restoreThere();
        expect((await week()).map((s) => s.note).sort()).toEqual(["Covering", "Swapped"]);
      } finally {
        rmSync(uploads, { recursive: true, force: true });
      }
    });
  });

  it("ends with its role when the role is removed", async () => {
    at("2026-12-16");
    const { db, send, id, shift } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
    await send("DELETE", `/api/work-map/roles/${id}`);
    expect(db.prepare("SELECT COUNT(*) AS n FROM role_shift_repeats").get()).toEqual({ n: 0 });
  });

  it("one saved before repeats had their own place carries over and keeps going", async () => {
    at("2026-12-16");
    const dir = mkdtempSync(join(tmpdir(), "docier-shifts-"));
    try {
      const file = join(dir, "docier.db");
      const first = openDatabase(file);
      const occupantId = ensureOccupant(first).id;
      const app = createApp(first);
      const roleId = (
        (await (
          await app.request("/api/work-map/roles", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ kind: "job", title: "Nurse", organization: "Penn Medicine", startDate: "2022-03-01", isCurrent: true }),
          })
        ).json()) as any
      ).role.id as string;
      const insert = first.prepare(
        `INSERT INTO role_shifts (id, occupant_id, role_id, day, start_time, end_time, name, note, series_id, repeat_through, created_at)
         VALUES (?, ?, ?, ?, '19:00', '07:00', 'Night', '', 'old', '2026-12-22', 'x')`,
      );
      insert.run("a", occupantId, roleId, "2026-12-15");
      insert.run("b", occupantId, roleId, "2026-12-22");
      first.close();
      const db = openDatabase(file);
      expect(db.prepare("SELECT series_id, through FROM role_shift_repeats").all()).toEqual([{ series_id: "old", through: "2026-12-22" }]);
      expect(db.prepare("SELECT COUNT(*) AS n FROM role_shifts WHERE repeat_through IS NOT NULL").get()).toEqual({ n: 0 });
      const shifts = (await (await createApp(db).request("/api/shifts")).json()) as any;
      expect(shifts.shifts.at(-1).day).toBe("2027-12-14");
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("weeks saved before they said which repeat day they fill are marked from what still matches the repeat", async () => {
    at("2026-12-16");
    const dir = mkdtempSync(join(tmpdir(), "docier-shifts-"));
    try {
      const file = join(dir, "docier.db");
      const first = openDatabase(file);
      ensureOccupant(first);
      const app = createApp(first);
      const call = async (method: string, path: string, body?: unknown) =>
        (await (await app.request(path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).json()) as any;
      const roleId = (await call("POST", "/api/work-map/roles", { kind: "job", title: "Nurse", organization: "Penn Medicine", startDate: "2022-03-01", isCurrent: true })).role.id as string;
      await call("POST", `/api/roles/${roleId}/shifts`, { day: "2026-12-15", start: "19:00", end: "07:00", name: "Night", note: "", repeatOpen: true });
      const weeks = (await call("GET", "/api/shifts")).shifts as any[];
      const changed = weeks.find((s) => s.day === "2026-12-22")!;
      await call("PUT", `/api/shifts/${changed.id}`, { day: "2026-12-23", note: "Swapped" });
      first.exec("UPDATE role_shifts SET slot_day = NULL");
      first.close();
      const db = openDatabase(file);
      const rows = db.prepare("SELECT id, day, slot_day FROM role_shifts").all() as Array<{ id: string; day: string; slot_day: string | null }>;
      expect(rows.find((r) => r.id === changed.id)!.slot_day).toBeNull();
      expect(rows.filter((r) => r.id !== changed.id).every((r) => r.slot_day === r.day)).toBe(true);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("a backup's format", () => {
    const formatOf = (bytes: Uint8Array) =>
      (JSON.parse(strFromU8(unzipSync(bytes)["manifest.json"]!)) as { formatVersion: number }).formatVersion;

    it("is the newer one when it holds a repeat with no end date, so a release before them refuses it", async () => {
      at("2026-12-16");
      const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
      try {
        const { db, send, id, shift } = await setup();
        await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
        const bytes = createPortableArchive(db, ensureOccupant(db).id, uploads);
        expect(formatOf(bytes)).toBe(2);
        const target = install(uploads);
        restorePortableArchive(target.db, ensureOccupant(target.db).id, uploads, bytes);
        expect(((await target.send("GET", "/api/shifts")).body.shifts as any[]).every((s) => s.repeat_open)).toBe(true);
      } finally {
        rmSync(uploads, { recursive: true, force: true });
      }
    });

    it("stays the first one without such a repeat, and this release still restores it", async () => {
      at("2026-12-16");
      const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
      try {
        const { db, send, id, shift } = await setup();
        await send("POST", `/api/roles/${id}/shifts`, shift({ repeatUntil: "2026-12-29" }));
        const bytes = createPortableArchive(db, ensureOccupant(db).id, uploads);
        expect(formatOf(bytes)).toBe(1);
        const target = install(uploads);
        restorePortableArchive(target.db, ensureOccupant(target.db).id, uploads, bytes);
        expect(((await target.send("GET", "/api/shifts")).body.shifts as any[]).map((s) => s.day)).toEqual([
          "2026-12-15",
          "2026-12-22",
          "2026-12-29",
        ]);
      } finally {
        rmSync(uploads, { recursive: true, force: true });
      }
    });
  });

  it("one from a backup saved before repeats had their own place keeps going once restored", async () => {
    at("2026-12-16");
    const uploads = mkdtempSync(join(tmpdir(), "docier-shifts-"));
    try {
      const { db, send, id, shift } = await setup();
      await send("POST", `/api/roles/${id}/shifts`, shift({ repeatUntil: "2026-12-22" }));
      // How such a backup looked: the repeat marked on its weeks only.
      db.prepare("UPDATE role_shifts SET repeat_through = '2026-12-22'").run();
      const bytes = createPortableArchive(db, ensureOccupant(db).id, uploads);
      const target = install(uploads);
      restorePortableArchive(target.db, ensureOccupant(target.db).id, uploads, bytes);
      expect(target.db.prepare("SELECT COUNT(*) AS n FROM role_shifts WHERE repeat_through IS NOT NULL").get()).toEqual({ n: 0 });
      const restored = (await target.send("GET", "/api/shifts")).body.shifts as any[];
      expect(restored.at(-1).day).toBe("2027-12-14");
      expect(restored.every((s) => s.repeat_open)).toBe(true);
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });

  it("stops filling once the role has ended", async () => {
    at("2026-12-16");
    const { send, id, shift, list } = await setup();
    await send("POST", `/api/roles/${id}/shifts`, shift({ repeatOpen: true }));
    const before = (await list()).shifts.length;
    const role = (await send("GET", "/api/work-map")).body.roles.find((r: any) => r.id === id);
    const ended = await send("PUT", `/api/work-map/roles/${id}`, { ...role, isCurrent: false, endDate: "2027-01-31" });
    expect(ended.status).toBe(200);
    expect((await send("GET", "/api/work-map")).body.roles.find((r: any) => r.id === id).isCurrent).toBe(false);
    at("2027-06-16");
    expect((await list()).shifts.length).toBe(before);
  });
});

describe("a job's shift types", () => {
  const details = (db: ReturnType<typeof openDatabase>, id: string) =>
    JSON.parse(
      (db.prepare("SELECT details_json FROM work_history_details WHERE work_history_id = ?").get(id) as { details_json: string }).details_json,
    ) as { team: { department: string }; shifts: Array<{ name: string }> };

  it("saves a job's shift types and leaves the rest of its work setup", async () => {
    const { db, send, id, list } = await setup();
    await send("PUT", `/api/work-map/roles/${id}/work-setup`, {
      shifts: [{ name: "Night", start: "19:00", end: "07:00" }],
      team: { department: "ICU" },
    });
    const night = (await list()).roles[0].namedShifts[0];
    const saved = await send("PUT", `/api/work-map/roles/${id}/shift-types`, {
      shifts: [night, { name: "Weekend", start: "08:00", end: "20:00" }],
    });
    expect(saved.status).toBe(200);
    expect(saved.body.shifts.map((s: any) => s.name)).toEqual(["Night", "Weekend"]);
    expect(saved.body.shifts[0].id).toBe(night.id);
    expect((await list()).roles[0].namedShifts.map((s: any) => s.name)).toEqual(["Night", "Weekend"]);
    expect(details(db, id).team.department).toBe("ICU");
  });

  it("refuses a repeated name", async () => {
    const { send, id } = await setup();
    const saved = await send("PUT", `/api/work-map/roles/${id}/shift-types`, {
      shifts: [
        { name: "Night", start: "19:00", end: "07:00" },
        { name: "night", start: "20:00", end: "08:00" },
      ],
    });
    expect(saved.status).toBe(400);
    expect(saved.body.error).toBe("shift-name-taken");
  });

  it("refuses a new type whose start and end are the same", async () => {
    const { send, id } = await setup();
    const saved = await send("PUT", `/api/work-map/roles/${id}/shift-types`, { shifts: [{ name: "Odd", start: "08:00", end: "08:00" }] });
    expect(saved.status).toBe(400);
    expect(saved.body.error).toBe("shift-time-invalid");
  });

  it("still saves a job whose stored types already repeat a name, refusing only new repeats", async () => {
    const { db, send, id, list } = await setup();
    const row = db.prepare("SELECT details_json FROM work_history_details WHERE work_history_id = ?").get(id) as { details_json: string };
    const stored = JSON.parse(row.details_json) as Record<string, unknown>;
    stored.shifts = [
      { id: "a", name: "Night", start: "19:00", end: "07:00" },
      { id: "b", name: "night", start: "20:00", end: "08:00" },
    ];
    db.prepare("UPDATE work_history_details SET details_json = ? WHERE work_history_id = ?").run(JSON.stringify(stored), id);
    const types = (await list()).roles[0].namedShifts;
    const setupSaved = await send("PUT", `/api/work-map/roles/${id}/work-setup`, { shifts: types, team: { department: "ICU" } });
    expect(setupSaved.status).toBe(200);
    const added = await send("PUT", `/api/work-map/roles/${id}/shift-types`, { shifts: [...types, { name: "On call", start: "08:00", end: "12:00" }] });
    expect(added.status).toBe(200);
    const again = await send("PUT", `/api/work-map/roles/${id}/shift-types`, { shifts: [...types, { name: "NIGHT", start: "08:00", end: "12:00" }] });
    expect(again.body.error).toBe("shift-name-taken");
  });

  it("refuses an unknown role", async () => {
    const { send } = await setup();
    const saved = await send("PUT", "/api/work-map/roles/nope/shift-types", { shifts: [] });
    expect(saved.status).toBe(404);
  });
});
