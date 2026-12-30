import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { ensureOccupant } from "./occupant";
import { createPortableArchive, restorePortableArchive } from "./portability";

async function setup() {
  const db = openDatabase(":memory:");
  const app = createApp(db);
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  const nurse = (await send("POST", "/api/work-map/roles", { kind: "job", title: "Registered Nurse", organization: "Penn Medicine", startDate: "2023-01-09", isCurrent: true })).body.role.id as string;
  const schedule = (await send("POST", "/api/pay-schedules", { name: "Penn biweekly", kind: "biweekly", periodStart: "2026-12-06" })).body.schedule.id as string;
  await send("PUT", `/api/work-map/roles/${nurse}/pay`, { compensation: { amount: 24.5, payType: "hourly", payScheduleId: schedule } });
  return { db, send, nurse, schedule };
}

const NOT_PAID = { outcome: "not-paid", from: "2026-12-24", through: "2026-12-24", note: "Payroll error" };

describe("Payday changes on the server", () => {
  it("adds, lists, changes and removes a change", async () => {
    const { send, nurse, schedule } = await setup();
    const added = await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: schedule, jobId: nurse });
    expect(added.status).toBe(201);
    const id = added.body.change.id as string;
    expect((await send("GET", "/api/payday-changes")).body.changes).toEqual([expect.objectContaining({ id, outcome: "not-paid", note: "Payroll error" })]);
    expect((await send("GET", "/api/pay-schedules")).body.changes).toEqual([expect.objectContaining({ id })]);

    const changed = await send("PUT", `/api/payday-changes/${id}`, { scheduleId: schedule, jobId: nurse, outcome: "paid-late", from: "2026-12-24", through: "2026-12-24", paidOn: "2026-12-28", note: "" });
    expect(changed.body.change).toMatchObject({ id, outcome: "paid-late", paidOn: "2026-12-28", createdAt: added.body.change.createdAt });

    expect((await send("DELETE", `/api/payday-changes/${id}`)).status).toBe(200);
    expect((await send("GET", "/api/payday-changes")).body.changes).toEqual([]);
    expect((await send("DELETE", `/api/payday-changes/${id}`)).status).toBe(404);
  });

  it("refuses a change that doesn't add up, a schedule or job it doesn't know, and says which", async () => {
    const { send, nurse, schedule } = await setup();
    expect((await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: schedule, jobId: nurse, outcome: "paid-late" })).body).toEqual({ error: "paid-on-required" });
    expect((await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: "gone", jobId: nurse }))).toEqual({ status: 400, body: { error: "pay-schedule-not-found" } });
    expect((await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: schedule, jobId: "gone" }))).toEqual({ status: 400, body: { error: "job-not-found" } });
    expect((await send("PUT", "/api/payday-changes/gone", { ...NOT_PAID, scheduleId: schedule, jobId: nurse })).status).toBe(404);
  });

  it("removes a schedule's changes with it", async () => {
    const { send, nurse, schedule } = await setup();
    await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: schedule, jobId: nurse });
    await send("DELETE", `/api/pay-schedules/${schedule}`);
    expect((await send("GET", "/api/payday-changes")).body.changes).toEqual([]);
  });

  it("removes a job's changes with the job", async () => {
    const { send, nurse, schedule } = await setup();
    await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: schedule, jobId: nurse });
    await send("POST", "/api/payday-changes", { scheduleId: schedule, jobId: null, outcome: "moved", from: "2027-01-07", through: "2027-01-07", paidOn: "2027-01-06", note: "" });
    expect((await send("DELETE", `/api/work-map/roles/${nurse}`)).status).toBe(200);
    expect((await send("GET", "/api/payday-changes")).body.changes).toEqual([expect.objectContaining({ outcome: "moved" })]);
  });

  it("drops a one-payday change or a move whose day the changed schedule no longer pays, and keeps the rest", async () => {
    const { send, nurse, schedule } = await setup();
    await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: schedule, jobId: nurse });
    await send("POST", "/api/payday-changes", { scheduleId: schedule, jobId: null, outcome: "moved", from: "2027-01-07", through: "2027-01-07", paidOn: "2027-01-06", note: "" });
    await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: schedule, jobId: nurse, from: "2027-02-04", through: null });
    // A week later: Dec 24 and Jan 7 are no longer paydays; the run from Feb 4 still covers paydays.
    expect((await send("PUT", `/api/pay-schedules/${schedule}`, { name: "Penn biweekly", kind: "biweekly", periodStart: "2026-12-13" })).status).toBe(200);
    expect((await send("GET", "/api/payday-changes")).body.changes).toEqual([expect.objectContaining({ from: "2027-02-04", through: null })]);
  });

  it("keeps the changes in a backup", async () => {
    const { db, send, nurse, schedule } = await setup();
    const id = (await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: schedule, jobId: nurse })).body.change.id as string;
    const uploads = mkdtempSync(join(tmpdir(), "docier-payday-changes-"));
    try {
      const archive = createPortableArchive(db, ensureOccupant(db).id, uploads);
      const fresh = openDatabase(":memory:");
      restorePortableArchive(fresh, ensureOccupant(fresh).id, uploads, archive);
      const app = createApp(fresh, { uploadsDir: uploads });
      const listed = (await (await app.request("/api/payday-changes")).json()) as any;
      expect(listed.changes).toEqual([expect.objectContaining({ id, outcome: "not-paid", jobId: nurse, scheduleId: schedule })]);
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });
});

describe("Review fixes for payday changes on the server", () => {
  it("refuses a change for a payday the schedule no longer makes, and keeps a run that still covers some", async () => {
    const { send, nurse, schedule } = await setup();
    // Another window moved the schedule a week: Dec 24 is no longer a payday.
    await send("PUT", `/api/pay-schedules/${schedule}`, { name: "Penn biweekly", kind: "biweekly", periodStart: "2026-12-13" });
    expect(await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: schedule, jobId: nurse })).toEqual({ status: 400, body: { error: "payday-not-found" } });
    expect(await send("POST", "/api/payday-changes", { scheduleId: schedule, jobId: null, outcome: "moved", from: "2026-12-24", through: "2026-12-24", paidOn: "2026-12-23", note: "" })).toEqual({ status: 400, body: { error: "payday-not-found" } });
    expect((await send("GET", "/api/payday-changes")).body.changes).toEqual([]);
    expect((await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: schedule, jobId: nurse, through: "2027-01-21" })).status).toBe(201);
  });

  it("drops a job's change on a payday that no longer pays that job, though the schedule still pays that day", async () => {
    const { send } = await setup();
    const brief = (await send("POST", "/api/work-map/roles", { kind: "job", title: "Per diem", organization: "Penn Medicine", startDate: "2026-12-10", endDate: "2026-12-10", isCurrent: false })).body.role.id as string;
    const body = { name: "Weekly", kind: "weekly", periodStart: "2026-12-06", paydayAfter: 5, weekend: "keep" };
    const weekly = (await send("POST", "/api/pay-schedules", body)).body.schedule.id as string;
    await send("PUT", `/api/work-map/roles/${brief}/pay`, { compensation: { amount: 24.5, payType: "hourly", payScheduleId: weekly } });
    expect((await send("POST", "/api/payday-changes", { ...NOT_PAID, scheduleId: weekly, jobId: brief, from: "2026-12-17", through: "2026-12-17" })).status).toBe(201);
    expect((await send("PUT", `/api/pay-schedules/${weekly}`, { ...body, paydayAfter: 12 })).status).toBe(200);
    expect((await send("GET", "/api/payday-changes")).body.changes).toEqual([]);
  });
});
