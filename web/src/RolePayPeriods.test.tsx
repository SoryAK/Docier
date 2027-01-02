import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { RolePayPeriods } from "./RolePayPeriods";
import { RoleView } from "./RoleView";
import { stubBrowser, useRealApp } from "./test/app-fetch";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 10, 0));
  stubBrowser();
  server = useRealApp();
});
afterEach(() => {
  cleanup();
  server.close();
  vi.useRealTimers();
});

const json = (body: unknown) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const roleOf = async (id: string) => ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles.find((item) => item.id === id)!;

async function addJob(body: Record<string, unknown> = {}): Promise<string> {
  const response = await fetch("/api/work-map/roles", {
    method: "POST",
    ...json({ kind: "job", title: "Registered Nurse", organization: "Penn Medicine", startDate: "2023-01-09", isCurrent: true, ...body }),
  });
  return ((await response.json()) as { role: { id: string } }).role.id;
}
async function onSchedule(job: string): Promise<string> {
  const response = await fetch("/api/pay-schedules", { method: "POST", ...json({ name: "Penn biweekly", kind: "biweekly", periodStart: "2026-12-06" }) });
  const id = ((await response.json()) as { schedule: { id: string } }).schedule.id;
  await fetch(`/api/work-map/roles/${job}/pay`, { method: "PUT", ...json({ compensation: { amount: 24.5, payType: "hourly", payScheduleId: id } }) });
  return id;
}
async function addShift(job: string, day: string) {
  await fetch(`/api/work-map/roles/${job}/work-setup`, { method: "PUT", ...json({ shifts: [{ name: "Night", start: "19:00", end: "07:00" }] }) });
  await fetch(`/api/roles/${job}/shifts`, { method: "POST", ...json({ day, start: "19:00", end: "07:00", name: "Night", note: "" }) });
}

async function show(job: string, onEdit = vi.fn()) {
  render(<RolePayPeriods role={await roleOf(job)} onEdit={onEdit} />);
  return { card: within(await screen.findByRole("region", { name: "Pay periods" })), onEdit };
}

describe("A job's pay periods", () => {
  it("says there is no pay schedule yet, and opens the job's pay settings to pick one", async () => {
    const job = await addJob();
    const { card, onEdit } = await show(job);
    expect(await card.findByText("No pay schedule yet.")).toBeTruthy();
    expect(card.getByText("Pick one in this job's pay settings.")).toBeTruthy();
    await userEvent.setup().click(card.getByRole("button", { name: "Open pay settings" }));
    expect(onEdit).toHaveBeenCalledWith("pay");
  });

  it("names its schedule and shows this period and its payday", async () => {
    const job = await addJob();
    await onSchedule(job);
    const { card, onEdit } = await show(job);
    expect(await card.findByText("Penn biweekly")).toBeTruthy();
    expect(card.getByText("Every two weeks · paid 5 days after")).toBeTruthy();
    expect(card.getByText("This period: Dec 6 – Dec 19 · payday Thu, Dec 24")).toBeTruthy();
    await userEvent.setup().click(card.getByRole("button", { name: "Change pay schedule" }));
    expect(onEdit).toHaveBeenCalledWith("pay");
  });

  it("shows a past job's last period, the one holding the day it ended", async () => {
    const job = await addJob({ endDate: "2026-06", isCurrent: false });
    await onSchedule(job);
    const { card } = await show(job);
    expect(await card.findByText("Last period: Jun 21 – Jul 4 · payday Thu, Jul 9")).toBeTruthy();
  });

  it("lists the job's next shifts and paydays, then past ones, ten at a time", async () => {
    const job = await addJob();
    await onSchedule(job);
    await addShift(job, "2026-12-21");
    const { card } = await show(job);
    const next = within(await card.findByRole("list", { name: "Coming up for this job" }));
    const rows = next.getAllByRole("listitem");
    expect(rows).toHaveLength(10);
    expect(rows[0]!.textContent).toContain("Mon, Dec 21");
    expect(rows[0]!.textContent).toContain("Night");
    expect(rows[1]!.textContent).toContain("Thu, Dec 24");
    expect(rows[1]!.textContent).toContain("Payday · pays for Dec 6 – Dec 19");

    const past = within(card.getByRole("list", { name: "Past for this job" }));
    expect(past.getAllByRole("listitem")).toHaveLength(10);
    expect(past.getAllByRole("listitem")[0]!.textContent).toContain("Thu, Dec 10");
    const user = userEvent.setup();
    await user.click(card.getByRole("button", { name: "Show more past" }));
    expect(past.getAllByRole("listitem")).toHaveLength(20);
    await user.click(card.getByRole("button", { name: "Show more coming up" }));
    expect(next.getAllByRole("listitem")).toHaveLength(20);
  });

  it("names the schedule the job is on now, even when the page loaded before it was picked", async () => {
    const job = await addJob();
    const before = await roleOf(job);
    await onSchedule(job);
    render(<RolePayPeriods role={before} onEdit={vi.fn()} />);
    const card = within(await screen.findByRole("region", { name: "Pay periods" }));
    expect(await card.findByText("Penn biweekly")).toBeTruthy();
    expect(card.queryByText("No pay schedule yet.")).toBeNull();
  });

  it("loads again when the job is saved, so a schedule picked in its pay settings shows", async () => {
    const job = await addJob();
    const { rerender } = render(<RolePayPeriods role={await roleOf(job)} onEdit={vi.fn()} />);
    const card = within(await screen.findByRole("region", { name: "Pay periods" }));
    await card.findByText("No pay schedule yet.");
    await onSchedule(job);
    rerender(<RolePayPeriods role={await roleOf(job)} onEdit={vi.fn()} />);
    expect(await card.findByText("Penn biweekly")).toBeTruthy();
  });

  it("shows a job that hasn't started yet its first period, which its list has too", async () => {
    const job = await addJob({ startDate: "2027-02-01" });
    await onSchedule(job);
    const { card } = await show(job);
    expect(await card.findByText("First period: Jan 31 – Feb 13 · payday Thu, Feb 18")).toBeTruthy();
    const next = within(card.getByRole("list", { name: "Coming up for this job" }));
    expect(next.getAllByRole("listitem")[0]!.textContent).toContain("Thu, Feb 18");
  });

  it("lists the paydays of a past job with no start date back to its last period", async () => {
    const job = await addJob({ startDate: "", endDate: "2019-05", isCurrent: false });
    await onSchedule(job);
    const { card } = await show(job);
    const last = await card.findByText(/^Last period: /);
    const past = within(card.getByRole("list", { name: "Past for this job" }));
    const payday = last.textContent!.split("payday ")[1]!;
    expect(past.getAllByRole("listitem")[0]!.textContent).toContain(payday);
  });

  it("lists a past job's own shifts", async () => {
    const job = await addJob();
    await addShift(job, "2026-12-01");
    await fetch(`/api/work-map/roles/${job}`, { method: "PUT", ...json({ kind: "job", title: "Registered Nurse", organization: "Penn Medicine", startDate: "2023-01-09", endDate: "2026-12-10", isCurrent: false }) });
    const { card } = await show(job);
    const past = within(await card.findByRole("list", { name: "Past for this job" }));
    expect(past.getAllByRole("listitem")[0]!.textContent).toContain("Night");
  });

  it("opens a past job's shift to change or remove it there, since Schedule leaves it out", async () => {
    const job = await addJob();
    await addShift(job, "2026-12-01");
    await fetch(`/api/work-map/roles/${job}`, { method: "PUT", ...json({ kind: "job", title: "Registered Nurse", organization: "Penn Medicine", startDate: "2023-01-09", endDate: "2026-12-10", isCurrent: false }) });
    const { card } = await show(job);
    const past = within(await card.findByRole("list", { name: "Past for this job" }));
    const user = userEvent.setup();
    await user.click(past.getByRole("button", { name: /Night · 19:00–07:00/ }));
    const form = within(await screen.findByRole("dialog", { name: "Change shift" }));
    await user.click(form.getByRole("button", { name: "Remove" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    await vi.waitFor(async () => expect(((await (await fetch("/api/shifts")).json()) as { shifts: unknown[] }).shifts).toEqual([]));
    await vi.waitFor(() => expect(card.queryByRole("list", { name: "Past for this job" })).toBeNull());
  });

  it("leaves out another job's shifts and paydays", async () => {
    const job = await addJob();
    const other = await addJob({ title: "Unit Clerk" });
    await onSchedule(other);
    await addShift(other, "2026-12-21");
    const { card } = await show(job);
    expect(await card.findByText("Nothing on the calendar for this job.")).toBeTruthy();
  });
});

describe("The job page's Pay periods card", () => {
  it("stays open the next time a job's page opens, as the occupant left it", async () => {
    window.localStorage.removeItem("docier:role-open-parts");
    const job = await addJob();
    const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    const role = roles.find((item) => item.id === job)!;
    render(<RoleView role={role} roles={roles} onSaved={() => {}} />);
    const card = screen.getByRole("heading", { level: 2, name: "Pay periods" }).closest("section")!;
    await userEvent.setup().click(within(card).getByRole("button", { name: /Open/ }));
    cleanup();
    render(<RoleView role={role} roles={roles} onSaved={() => {}} />);
    const again = screen.getByRole("heading", { level: 2, name: "Pay periods" }).closest("section")!;
    expect(within(again).getByRole("button", { name: /Close/ }).getAttribute("aria-expanded")).toBe("true");
    window.localStorage.removeItem("docier:role-open-parts");
  });

  it("folds like Pay & benefits and stays marked as yours alone", async () => {
    const job = await addJob();
    const role = await roleOf(job);
    const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    render(<RoleView role={role} roles={roles} onSaved={() => {}} />);
    const card = screen.getByRole("heading", { level: 2, name: "Pay periods" }).closest("section")!;
    expect(within(card).getByLabelText("Only you see this")).toBeTruthy();
    await userEvent.setup().click(within(card).getByRole("button", { name: /Open/ }));
    expect(await within(card).findByText("No pay schedule yet.")).toBeTruthy();
  });
});

describe("Review fixes for a job's pay periods", () => {
  it("says the events couldn't be loaded, rather than that the calendar is empty, with a way to try again", async () => {
    const job = await addJob();
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/schedule-events"));
    const { card } = await show(job);
    expect(await card.findByText("Events couldn't be loaded.")).toBeTruthy();
    expect(card.queryByText("Nothing on the calendar for this job.")).toBeNull();
    server.failWhen(() => false);
    await userEvent.setup().click(card.getByRole("button", { name: "Try again" }));
    expect(await card.findByText("Nothing on the calendar for this job.")).toBeTruthy();
    expect(card.queryByText("Events couldn't be loaded.")).toBeNull();
  });

  it("keeps the job's shifts when loading them again fails after the job is saved", async () => {
    const job = await addJob();
    await addShift(job, "2026-12-21");
    const view = render(<RolePayPeriods role={await roleOf(job)} onEdit={vi.fn()} />);
    const card = within(await screen.findByRole("region", { name: "Pay periods" }));
    expect((await card.findByRole("list", { name: "Coming up for this job" })).textContent).toContain("Night");
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/shifts"));
    view.rerender(<RolePayPeriods role={await roleOf(job)} onEdit={vi.fn()} />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(card.getByRole("list", { name: "Coming up for this job" }).textContent).toContain("Night");
  });

  it("lists a payday moved to before the job's first day, as the period above shows it", async () => {
    const job = await addJob({ startDate: "2026-12-20" });
    const response = await fetch("/api/pay-schedules", { method: "POST", ...json({ name: "Weekly", kind: "weekly", periodStart: "2026-12-14", paydayAfter: 0, weekend: "friday-before" }) });
    const schedule = ((await response.json()) as { schedule: { id: string } }).schedule.id;
    await fetch(`/api/work-map/roles/${job}/pay`, { method: "PUT", ...json({ compensation: { amount: 24.5, payType: "hourly", payScheduleId: schedule } }) });
    const { card } = await show(job);
    expect(await card.findByText("First period: Dec 14 – Dec 20 · payday Fri, Dec 18")).toBeTruthy();
    const lists = card.getAllByRole("list").map((list) => list.textContent).join(" ");
    expect(lists).toContain("Fri, Dec 18");
    expect(lists).toContain("Payday · pays for Dec 14 – Dec 20");
  });

  it("says the pay schedules couldn't be loaded, with a way to try again", async () => {
    const job = await addJob();
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/pay-schedules"));
    const { card } = await show(job);
    expect(await card.findByText("Pay schedules couldn't be loaded.")).toBeTruthy();
    server.failWhen(() => false);
    await userEvent.setup().click(card.getByRole("button", { name: "Try again" }));
    expect(await card.findByText("No pay schedule yet.")).toBeTruthy();
  });
});

describe("A job's pay periods, second review", () => {
  it("shows a job's payday for its own days only, though another job on the same schedule is paid that day too", async () => {
    const ended = await addJob({ startDate: "2026-12-01", endDate: "2026-12-19", isCurrent: false });
    const current = await addJob({ title: "Charge Nurse" });
    const response = await fetch("/api/pay-schedules", { method: "POST", ...json({ name: "Daily", kind: "every-n-days", everyDays: 1, periodStart: "2026-12-01", paydayAfter: 0, weekend: "monday-after" }) });
    const schedule = ((await response.json()) as { schedule: { id: string } }).schedule.id;
    for (const job of [ended, current]) {
      await fetch(`/api/work-map/roles/${job}/pay`, { method: "PUT", ...json({ compensation: { amount: 24.5, payType: "hourly", payScheduleId: schedule } }) });
    }
    const { card } = await show(ended);
    const lists = () => card.getAllByRole("list").map((list) => list.textContent).join(" ");
    await vi.waitFor(() => expect(lists()).toContain("Mon, Dec 21"));
    expect(lists()).not.toContain("Dec 19 – Dec 21");
  });

  it("says the shifts couldn't be loaded, rather than that the calendar is empty, with a way to try again", async () => {
    const job = await addJob();
    await addShift(job, "2026-12-21");
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/shifts"));
    const { card } = await show(job);
    expect(await card.findByText("Shifts couldn't be loaded.")).toBeTruthy();
    expect(card.queryByText("Nothing on the calendar for this job.")).toBeNull();
    server.failWhen(() => false);
    await userEvent.setup().click(card.getByRole("button", { name: "Try again" }));
    expect((await card.findByRole("list", { name: "Coming up for this job" })).textContent).toContain("Night");
    expect(card.queryByText("Shifts couldn't be loaded.")).toBeNull();
  });
});

describe("A job's pay periods, third review", () => {
  it("doesn't reopen a shift with what it was before a save, while the shifts load again", async () => {
    const job = await addJob();
    await addShift(job, "2026-12-01");
    await fetch(`/api/work-map/roles/${job}`, { method: "PUT", ...json({ kind: "job", title: "Registered Nurse", organization: "Penn Medicine", startDate: "2023-01-09", endDate: "2026-12-10", isCurrent: false }) });
    const { card } = await show(job);
    const past = within(await card.findByRole("list", { name: "Past for this job" }));
    const user = userEvent.setup();
    await user.click(past.getByRole("button", { name: /Night · 19:00–07:00/ }));
    const form = within(await screen.findByRole("dialog", { name: "Change shift" }));
    // Hold the next load of the shifts, the one after the save.
    const realFetch = globalThis.fetch;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let saved = false;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (saved && (init?.method ?? "GET") === "GET" && url.endsWith("/api/shifts")) await held;
      const response = await realFetch(input, init);
      if (init?.method === "PUT" && url.includes("/api/shifts/")) saved = true;
      return response;
    }) as typeof fetch;
    try {
      await user.type(form.getByRole("textbox", { name: "Note" }), "Charge");
      await user.click(form.getByRole("button", { name: "Save" }));
      await vi.waitFor(() => expect(screen.queryByRole("dialog", { name: "Change shift" })).toBeNull());
      expect((past.getByRole("button", { name: /Night · 19:00–07:00/ }) as HTMLButtonElement).disabled).toBe(true);
      release();
      await vi.waitFor(() => expect((past.getByRole("button", { name: /Night · 19:00–07:00/ }) as HTMLButtonElement).disabled).toBe(false));
    } finally {
      release();
      globalThis.fetch = realFetch;
    }
  });

  it("warns of a short rest in a shift opened here, by the occupant's rest minimum", async () => {
    const job = await addJob();
    await addShift(job, "2026-12-21");
    await fetch(`/api/roles/${job}/shifts`, { method: "POST", ...json({ day: "2026-12-22", start: "10:00", end: "18:00", name: "Day", note: "" }) });
    const { card } = await show(job);
    const next = within(await card.findByRole("list", { name: "Coming up for this job" }));
    await userEvent.setup().click(next.getByRole("button", { name: /Day · 10:00–18:00/ }));
    const form = within(await screen.findByRole("dialog", { name: "Change shift" }));
    expect(await form.findByText(/Only 3 h rest after Night/)).toBeTruthy();
  });
});
