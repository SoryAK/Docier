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
