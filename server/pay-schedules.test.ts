import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { createPortableArchive, restorePortableArchive } from "./portability";
import { ensureOccupant } from "./occupant";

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
  const addJob = async (title: string) =>
    (await send("POST", "/api/work-map/roles", { kind: "job", title, organization: "Penn Medicine", startDate: "2023-01-09", isCurrent: true })).body.role.id as string;
  const pay = async (id: string) => ((await send("GET", "/api/work-map")).body.roles as any[]).find((role) => role.id === id)!.details;
  return { db, app, send, addJob, pay };
}

const BIWEEKLY = { name: "Penn biweekly", kind: "biweekly", periodStart: "2026-12-06" };
const hourly = (amount: number, more: Record<string, unknown> = {}) => ({ compensation: { amount, payType: "hourly", ...more } });

describe("Pay schedules on the server", () => {
  it("adds, lists, changes and removes a schedule, and refuses a name already used", async () => {
    const { send } = await setup();
    const added = await send("POST", "/api/pay-schedules", BIWEEKLY);
    expect(added.status).toBe(201);
    expect(added.body.schedule).toMatchObject({ name: "Penn biweekly", kind: "biweekly", periodStart: "2026-12-06", paydayAfter: 5, weekend: "friday-before" });
    const id = added.body.schedule.id as string;
    expect((await send("POST", "/api/pay-schedules", { ...BIWEEKLY, name: "penn BIWEEKLY" })).body).toEqual({ error: "name-taken" });
    expect((await send("POST", "/api/pay-schedules", { name: "Odd", kind: "every-n-days", periodStart: "2026-01-01", everyDays: 0 })).status).toBe(400);

    const changed = await send("PUT", `/api/pay-schedules/${id}`, { ...BIWEEKLY, name: "Penn every two weeks", paydayAfter: 6 });
    expect(changed.body.schedule).toMatchObject({ id, name: "Penn every two weeks", paydayAfter: 6, createdAt: added.body.schedule.createdAt });
    expect((await send("GET", "/api/pay-schedules")).body.schedules.map((s: any) => s.name)).toEqual(["Penn every two weeks"]);

    expect((await send("DELETE", `/api/pay-schedules/${id}`)).body).toEqual({ cleared: [] });
    expect((await send("GET", "/api/pay-schedules")).body.schedules).toEqual([]);
    expect((await send("PUT", `/api/pay-schedules/${id}`, BIWEEKLY)).status).toBe(404);
    expect((await send("DELETE", `/api/pay-schedules/${id}`)).status).toBe(404);
  });

  it("lets a job pick a schedule, and refuses one that doesn't exist", async () => {
    const { send, addJob, pay } = await setup();
    const nurse = await addJob("Registered Nurse");
    const id = (await send("POST", "/api/pay-schedules", BIWEEKLY)).body.schedule.id as string;
    expect((await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5, { payScheduleId: id }))).status).toBe(200);
    expect((await pay(nurse)).compensation.payScheduleId).toBe(id);
    expect((await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5, { payScheduleId: "gone" })))).toEqual({ status: 400, body: { error: "pay-schedule-not-found" } });

    const listed = (await send("GET", "/api/pay-schedules")).body;
    expect(listed.jobs).toEqual([
      expect.objectContaining({ id: nurse, title: "Registered Nurse", organization: "Penn Medicine", current: true, startDate: "2023-01-09", pay: expect.objectContaining({ payScheduleId: id, amount: 24.5 }) }),
    ]);
  });

  it("removing a schedule clears it from its jobs, which keep its frequency, or none for every N days", async () => {
    const { send, addJob, pay } = await setup();
    const nurse = await addJob("Registered Nurse");
    const clerk = await addJob("Unit Clerk");
    const two = (await send("POST", "/api/pay-schedules", BIWEEKLY)).body.schedule.id as string;
    const odd = (await send("POST", "/api/pay-schedules", { name: "Every ten", kind: "every-n-days", periodStart: "2026-01-01", everyDays: 10 })).body.schedule.id as string;
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5, { payScheduleId: two }));
    await send("PUT", `/api/work-map/roles/${clerk}/pay`, hourly(19, { payScheduleId: two }));

    const removed = await send("DELETE", `/api/pay-schedules/${two}`);
    expect(removed.body.cleared.sort()).toEqual([nurse, clerk].sort());
    expect((await pay(nurse)).compensation).toMatchObject({ payScheduleId: null, frequency: "biweekly", amount: 24.5 });
    expect((await pay(clerk)).compensation).toMatchObject({ payScheduleId: null, frequency: "biweekly" });

    await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5, { payScheduleId: odd, frequency: "" }));
    await send("DELETE", `/api/pay-schedules/${odd}`);
    expect((await pay(nurse)).compensation).toMatchObject({ payScheduleId: null, frequency: "" });
  });

  it("logs a changed rate from today, from a given day, or not at all for earlier paydays too", async () => {
    const { send, addJob, pay } = await setup();
    const nurse = await addJob("Registered Nurse");
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5));
    const today = new Date();
    const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

    await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(26));
    expect((await pay(nurse)).payHistory.map(({ date, kind, amount, note }: any) => ({ date, kind, amount, note }))).toEqual([
      { date: "2023-01-09", kind: "adjustment", amount: 24.5, note: "Starting rate" },
      { date: day, kind: "raise", amount: 26, note: "" },
    ]);

    const history = (await pay(nurse)).payHistory;
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, { ...hourly(27), payHistory: history, rateDay: "2099-01-04" });
    expect((await pay(nurse)).payHistory.at(-1)).toMatchObject({ date: "2099-01-04", kind: "raise", amount: 27 });

    const again = (await pay(nurse)).payHistory;
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, { ...hourly(28), payHistory: again, rateFrom: "earlier" });
    expect((await pay(nurse)).payHistory).toHaveLength(3);
    expect((await pay(nurse)).payHistory.at(-1)).toMatchObject({ date: "2099-01-04", amount: 28 });

    expect((await send("PUT", `/api/work-map/roles/${nurse}/pay`, { ...hourly(29), payHistory: again, rateDay: "someday" })).body).toEqual({ error: "pay-event-date-invalid" });
  });

  it("keeps schedules and a job's link to one in a backup", async () => {
    const { db, send, addJob } = await setup();
    const nurse = await addJob("Registered Nurse");
    const id = (await send("POST", "/api/pay-schedules", BIWEEKLY)).body.schedule.id as string;
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5, { payScheduleId: id }));
    const uploads = mkdtempSync(join(tmpdir(), "docier-pay-schedules-"));
    try {
      const archive = createPortableArchive(db, ensureOccupant(db).id, uploads);

      const fresh = openDatabase(":memory:");
      restorePortableArchive(fresh, ensureOccupant(fresh).id, uploads, archive);
      const app = createApp(fresh, { uploadsDir: uploads });
      const listed = (await (await app.request("/api/pay-schedules")).json()) as any;
      expect(listed.schedules).toEqual([expect.objectContaining({ id, name: "Penn biweekly" })]);
      expect(listed.jobs[0].pay.payScheduleId).toBe(id);
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });
});

describe("Review fixes for pay schedules on the server", () => {
  it("logs a changed rate for a job with no start date", async () => {
    const { send, pay } = await setup();
    const id = (await send("POST", "/api/work-map/roles", { kind: "job", title: "Courier", organization: "Bay Freight", isCurrent: true })).body.role.id as string;
    await send("PUT", `/api/work-map/roles/${id}/pay`, hourly(20));
    await send("PUT", `/api/work-map/roles/${id}/pay`, { ...hourly(25), rateDay: "2026-12-21" });
    expect((await pay(id)).payHistory.map(({ date, amount }: any) => ({ date, amount }))).toEqual([{ date: "2026-12-21", amount: 25 }]);
  });

  it("keeps a job's schedule when a save doesn't mention it, and refuses an impossible rate day", async () => {
    const { send, addJob, pay } = await setup();
    const nurse = await addJob("Registered Nurse");
    const id = (await send("POST", "/api/pay-schedules", BIWEEKLY)).body.schedule.id as string;
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5, { payScheduleId: id }));
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, { compensation: { amount: 24.5, payType: "hourly", overtimeRate: 1.5 } });
    expect((await pay(nurse)).compensation.payScheduleId).toBe(id);
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5, { payScheduleId: null }));
    expect((await pay(nurse)).compensation.payScheduleId).toBeNull();
    expect((await send("PUT", `/api/work-map/roles/${nurse}/pay`, { ...hourly(26), rateDay: "2026-02-30" })).body).toEqual({ error: "pay-event-date-invalid" });
  });

  it("treats a link to a removed schedule, brought back by undo, as no schedule", async () => {
    const { send, addJob, pay } = await setup();
    const nurse = await addJob("Registered Nurse");
    const id = (await send("POST", "/api/pay-schedules", BIWEEKLY)).body.schedule.id as string;
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5, { payScheduleId: id }));
    await send("DELETE", `/api/pay-schedules/${id}`);
    const role = ((await send("GET", "/api/work-map")).body.roles as any[]).find((item) => item.id === nurse)!;
    const last = role.edits[0];
    expect((await send("POST", `/api/work-map/roles/${nurse}/edits/${last.id}/undo`)).status).toBe(200);
    expect((await pay(nurse)).compensation.payScheduleId).toBeNull();
    const listed = (await send("GET", "/api/pay-schedules")).body;
    expect(listed.jobs[0].pay.payScheduleId).toBeNull();
    const saved = await send("PUT", `/api/work-map/roles/${nurse}/pay`, { compensation: { ...(await pay(nurse)).compensation } });
    expect(saved.status).toBe(200);
    expect((await pay(nurse)).compensation.payScheduleId).toBeNull();
  });
});

describe("A job's frequency follows its pay schedule", () => {
  it("picking a schedule, or changing how often it pays, sets how often its jobs are paid", async () => {
    const { send, addJob, pay } = await setup();
    const nurse = await addJob("Registered Nurse");
    const id = (await send("POST", "/api/pay-schedules", BIWEEKLY)).body.schedule.id as string;
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5, { payScheduleId: id, frequency: "monthly" }));
    expect((await pay(nurse)).compensation.frequency).toBe("biweekly");
    await send("PUT", `/api/pay-schedules/${id}`, { name: "Penn monthly", kind: "monthly", monthDays: [1] });
    expect((await pay(nurse)).compensation).toMatchObject({ payScheduleId: id, frequency: "monthly" });
    // Every N days has no frequency of its own, so the job shows none rather than an old one.
    await send("PUT", `/api/pay-schedules/${id}`, { name: "Penn every ten", kind: "every-n-days", periodStart: "2026-01-01", everyDays: 10 });
    expect((await pay(nurse)).compensation.frequency).toBe("");
    expect((await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5, { payScheduleId: id, frequency: "monthly" }))).status).toBe(200);
    expect((await pay(nurse)).compensation.frequency).toBe("");
  });
});

describe("An internship on a pay schedule", () => {
  it("is paid on it, follows it and is cleared from it like a job", async () => {
    const { send, pay } = await setup();
    const intern = (await send("POST", "/api/work-map/roles", { kind: "internship", title: "Nursing Intern", organization: "Penn Medicine", startDate: "2026-06-01", isCurrent: true })).body.role.id as string;
    const id = (await send("POST", "/api/pay-schedules", BIWEEKLY)).body.schedule.id as string;
    await send("PUT", `/api/work-map/roles/${intern}/pay`, hourly(18, { payScheduleId: id }));
    const listed = (await send("GET", "/api/pay-schedules")).body.jobs as Array<{ id: string; pay: { payScheduleId: string | null } }>;
    expect(listed.find((job) => job.id === intern)?.pay.payScheduleId).toBe(id);
    await send("PUT", `/api/pay-schedules/${id}`, { name: "Penn monthly", kind: "monthly", monthDays: [1] });
    expect((await pay(intern)).compensation.frequency).toBe("monthly");
    await send("DELETE", `/api/pay-schedules/${id}`);
    expect((await pay(intern)).compensation.payScheduleId).toBeNull();
  });
});

describe("Second review fixes for pay schedules on the server", () => {
  it("gives a job that started in a year alone no starting rate, so its pay saves again", async () => {
    const { send, pay } = await setup();
    const id = (await send("POST", "/api/work-map/roles", { kind: "job", title: "Courier", organization: "Bay Freight", startDate: "2023", isCurrent: true })).body.role.id as string;
    await send("PUT", `/api/work-map/roles/${id}/pay`, hourly(20));
    await send("PUT", `/api/work-map/roles/${id}/pay`, { ...hourly(25), rateDay: "2026-12-21" });
    const details = await pay(id);
    expect(details.payHistory.map(({ date, amount }: any) => ({ date, amount }))).toEqual([{ date: "2026-12-21", amount: 25 }]);
    expect((await send("PUT", `/api/work-map/roles/${id}/pay`, { compensation: details.compensation, payHistory: details.payHistory })).status).toBe(200);
  });

  it("refuses a rate change that would pass the history's limit, keeping what was saved", async () => {
    const { send, addJob, pay } = await setup();
    const nurse = await addJob("Registered Nurse");
    const full = Array.from({ length: 100 }, (_, i) => ({ date: `20${String(i).padStart(2, "0")}-01-01`, kind: "bonus", amount: 10, note: "" }));
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, { ...hourly(20), payHistory: full });
    const before = await pay(nurse);
    const refused = await send("PUT", `/api/work-map/roles/${nurse}/pay`, { ...hourly(25), payHistory: before.payHistory, rateDay: "2026-12-21" });
    expect(refused).toEqual({ status: 400, body: { error: "pay-history-full" } });
    expect(await pay(nurse)).toEqual(before);
  });

  it("writes a backup holding pay schedules in a format older releases refuse", async () => {
    const { db, send } = await setup();
    const uploads = mkdtempSync(join(tmpdir(), "docier-pay-format-"));
    const format = () => (JSON.parse(strFromU8(unzipSync(createPortableArchive(db, ensureOccupant(db).id, uploads))["manifest.json"]!)) as { formatVersion: number }).formatVersion;
    try {
      expect(format()).toBe(1);
      await send("POST", "/api/pay-schedules", BIWEEKLY);
      expect(format()).toBe(4);
    } finally {
      rmSync(uploads, { recursive: true, force: true });
    }
  });
});

describe("Third review fixes for pay schedules on the server", () => {
  it("undoing a pay edit keeps the frequency of the schedule the job is still on", async () => {
    const { send, addJob, pay } = await setup();
    const nurse = await addJob("Registered Nurse");
    const id = (await send("POST", "/api/pay-schedules", { name: "Weekly", kind: "weekly", periodStart: "2026-12-06" })).body.schedule.id as string;
    await send("PUT", `/api/work-map/roles/${nurse}/pay`, hourly(24.5, { payScheduleId: id }));
    expect((await pay(nurse)).compensation.frequency).toBe("weekly");
    await send("PUT", `/api/pay-schedules/${id}`, { name: "Monthly", kind: "monthly", monthDays: [1] });
    const role = ((await send("GET", "/api/work-map")).body.roles as any[]).find((item) => item.id === nurse)!;
    expect((await send("POST", `/api/work-map/roles/${nurse}/edits/${role.edits[0].id}/undo`)).status).toBe(200);
    expect((await pay(nurse)).compensation).toMatchObject({ payScheduleId: id, frequency: "monthly" });
  });

  it("counts an internship on a schedule like a job: listed, followed and cleared", async () => {
    const { send, pay } = await setup();
    const intern = (await send("POST", "/api/work-map/roles", { kind: "internship", title: "Nursing intern", organization: "Penn Medicine", startDate: "2023-01-09", isCurrent: true })).body.role.id as string;
    const id = (await send("POST", "/api/pay-schedules", BIWEEKLY)).body.schedule.id as string;
    expect((await send("PUT", `/api/work-map/roles/${intern}/pay`, hourly(18, { payScheduleId: id }))).status).toBe(200);
    expect((await send("GET", "/api/pay-schedules")).body.jobs.map((job: any) => job.id)).toEqual([intern]);
    await send("PUT", `/api/pay-schedules/${id}`, { name: "Penn monthly", kind: "monthly", monthDays: [1] });
    expect((await pay(intern)).compensation.frequency).toBe("monthly");
    expect((await send("DELETE", `/api/pay-schedules/${id}`)).body).toEqual({ cleared: [intern] });
    expect((await pay(intern)).compensation).toMatchObject({ payScheduleId: null, frequency: "monthly" });
  });
});
