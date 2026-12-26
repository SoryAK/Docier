import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { strFromU8, unzipSync } from "fflate";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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
  const addRole = async (title = "Technician", organization = "Giants Direct") =>
    (
      await send("POST", "/api/work-map/roles", { kind: "job", title, organization, startDate: "2022-03-01", isCurrent: true })
    ).body.role.id as string;
  const list = async () => (await send("GET", "/api/schedule-events")).body.events as any[];
  return { db, send, addRole, list };
}

const training = (extra: Record<string, unknown> = {}) => ({
  title: "Training",
  first: "2026-12-21",
  last: "2027-01-01",
  allDay: true,
  note: "Robotics certification",
  ...extra,
});

describe("schedule events", () => {
  it("adds an event that spans days, with its job, and lists it", async () => {
    const { send, addRole, list } = install();
    const roleId = await addRole();
    const added = await send("POST", "/api/schedule-events", training({ roleId }));
    expect(added.status).toBe(201);
    expect(added.body.event).toMatchObject({
      title: "Training",
      first: "2026-12-21",
      last: "2027-01-01",
      start: null,
      end: null,
      role_id: roleId,
      role_title: "Technician",
      organization: "Giants Direct",
      note: "Robotics certification",
    });
    expect(await list()).toEqual([added.body.event]);
  });

  it("lists events by their first day", async () => {
    const { send, list } = install();
    await send("POST", "/api/schedule-events", training());
    await send("POST", "/api/schedule-events", { title: "Call", first: "2026-12-17", allDay: false, start: "13:00", end: "13:30" });
    expect((await list()).map((e) => e.title)).toEqual(["Call", "Training"]);
  });

  it("changes an event with the fields that added it", async () => {
    const { send, list } = install();
    const id = (await send("POST", "/api/schedule-events", training())).body.event.id;
    const changed = await send("PUT", `/api/schedule-events/${id}`, training({ title: "Training week", last: "2026-12-27", allDay: false, start: "09:00", end: "17:00" }));
    expect(changed.status).toBe(200);
    expect(changed.body.event).toMatchObject({ id, title: "Training week", last: "2026-12-27", start: "09:00", end: "17:00" });
    expect(await list()).toHaveLength(1);
  });

  it("removes an event", async () => {
    const { send, list } = install();
    const id = (await send("POST", "/api/schedule-events", training())).body.event.id;
    expect((await send("DELETE", `/api/schedule-events/${id}`)).status).toBe(200);
    expect(await list()).toEqual([]);
    expect((await send("DELETE", `/api/schedule-events/${id}`)).status).toBe(404);
    expect((await send("PUT", `/api/schedule-events/${id}`, training())).status).toBe(404);
  });

  it("refuses what can't be an event, and saves nothing", async () => {
    const { send, list } = install();
    const backwards = await send("POST", "/api/schedule-events", training({ last: "2026-12-20" }));
    expect(backwards).toEqual({ status: 400, body: { error: "event-order-invalid" } });
    expect((await send("POST", "/api/schedule-events", training({ title: "" }))).body.error).toBe("event-title-missing");
    expect(await send("POST", "/api/schedule-events", training({ roleId: "nobody" }))).toEqual({ status: 404, body: { error: "event-job-missing" } });
    expect(await list()).toEqual([]);
  });

  it("removing a job keeps its events, without the job", async () => {
    const { send, addRole, list } = install();
    const roleId = await addRole();
    await send("POST", "/api/schedule-events", training({ roleId }));
    await send("DELETE", `/api/work-map/roles/${roleId}`);
    const [event] = await list();
    expect(event).toMatchObject({ title: "Training", role_id: null, role_title: null });
  });

  it("removing a job can take its events with it, and only its own", async () => {
    const { send, addRole, list } = install();
    const roleId = await addRole();
    const other = await addRole("Nurse", "Penn Medicine");
    await send("POST", "/api/schedule-events", training({ roleId }));
    await send("POST", "/api/schedule-events", training({ title: "Orientation", roleId: other }));
    await send("POST", "/api/schedule-events", training({ title: "Family visit" }));
    expect((await send("DELETE", `/api/work-map/roles/${roleId}?events=remove`)).status).toBe(200);
    expect((await list()).map((e) => e.title).sort()).toEqual(["Family visit", "Orientation"]);
  });

  it("a backup with an event is written in a format a release from before events refuses", async () => {
    const uploads = mkdtempSync(join(tmpdir(), "docier-events-"));
    try {
      const source = install(uploads);
      const formatOf = () =>
        (JSON.parse(strFromU8(unzipSync(createPortableArchive(source.db, ensureOccupant(source.db).id, uploads))["manifest.json"]!)) as { formatVersion: number }).formatVersion;
      expect(formatOf()).toBe(1);
      await source.send("POST", "/api/schedule-events", training());
      expect(formatOf()).toBe(3);
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });

  it("a backup keeps events", async () => {
    const uploads = mkdtempSync(join(tmpdir(), "docier-events-"));
    try {
      const source = install(uploads);
      const roleId = await source.addRole();
      await source.send("POST", "/api/schedule-events", training({ roleId }));
      await source.send("POST", "/api/schedule-events", { title: "Call", first: "2026-12-17", allDay: false, start: "13:00", end: "13:30" });
      const expected = await source.list();
      const bytes = createPortableArchive(source.db, ensureOccupant(source.db).id, uploads);
      const target = install(uploads);
      restorePortableArchive(target.db, ensureOccupant(target.db).id, uploads, bytes);
      expect(await target.list()).toEqual(expected);
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });

  it("events stay private", async () => {
    const { send } = install();
    await send("POST", "/api/schedule-events", training({ note: "Private training note" }));
    const map = await send("GET", "/api/work-map");
    expect(JSON.stringify(map.body)).not.toContain("Private training note");
  });
});
