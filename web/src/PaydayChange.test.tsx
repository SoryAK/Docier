import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { RolePayPeriods } from "./RolePayPeriods";
import { ScheduleCard } from "./ScheduleCard";
import { stubBrowser, useRealApp } from "./test/app-fetch";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 10, 0));
  stubBrowser();
  server = useRealApp();
  window.localStorage.removeItem("docier:schedule-filter");
});
afterEach(() => {
  cleanup();
  server.close();
  vi.useRealTimers();
});

const TODAY = new Date(2026, 11, 19);
const json = (body: unknown) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const changes = async () => ((await (await fetch("/api/payday-changes")).json()) as { changes: Array<Record<string, unknown>> }).changes;

async function addJob(title = "Registered Nurse"): Promise<string> {
  const response = await fetch("/api/work-map/roles", { method: "POST", ...json({ kind: "job", title, organization: "Penn Medicine", startDate: "2023-01-09", isCurrent: true }) });
  return ((await response.json()) as { role: { id: string } }).role.id;
}
async function onSchedule(jobs: string[]): Promise<string> {
  const response = await fetch("/api/pay-schedules", { method: "POST", ...json({ name: "Penn biweekly", kind: "biweekly", periodStart: "2026-12-06" }) });
  const id = ((await response.json()) as { schedule: { id: string } }).schedule.id;
  for (const job of jobs) await fetch(`/api/work-map/roles/${job}/pay`, { method: "PUT", ...json({ compensation: { amount: 24.5, payType: "hourly", payScheduleId: id } }) });
  return id;
}

async function openPayday(name: RegExp = /^Payday · Registered Nurse/) {
  render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
  const region = await screen.findByRole("region", { name: "Schedule" });
  const user = userEvent.setup();
  await user.click((await within(region).findAllByRole("button", { name }))[0]!);
  const card = within(await screen.findByRole("dialog", { name }));
  return { region, card, user };
}

describe("Changing a payday on Schedule", () => {
  it("asks what happened, shows only that answer's fields, and marks the payday Not paid", async () => {
    await onSchedule([await addJob()]);
    const { region, card, user } = await openPayday();
    await user.click(card.getByRole("button", { name: "Change this payday…" }));
    const asked = within(card.getByRole("group", { name: "What happened?" }));
    expect(asked.getAllByRole("button").map((chip) => chip.textContent)).toEqual(["Paid as expected", "Not paid", "Paid late", "Different amount", "Different rate", "Moved"]);
    await user.click(asked.getByRole("button", { name: "Not paid" }));
    expect(asked.getByRole("button", { name: "Not paid" }).getAttribute("aria-pressed")).toBe("true");
    expect(card.getByRole("textbox", { name: /Why/ })).toBeTruthy();
    expect(card.queryByLabelText("The day it came")).toBeNull();
    expect(card.queryByLabelText(/Amount/)).toBeNull();
    await user.type(card.getByRole("textbox", { name: /Why/ }), "Payroll error, paid with the next check");
    await user.click(card.getByRole("button", { name: "Save" }));
    expect((await within(region).findAllByRole("button", { name: /^Payday · Registered Nurse · Not paid/ })).length).toBeGreaterThan(0);
    expect(await changes()).toEqual([expect.objectContaining({ outcome: "not-paid", from: "2026-12-24", through: "2026-12-24", note: "Payroll error, paid with the next check" })]);
  });

  it("opens a changed payday to the change and its reason, edits it with the same fields, and removes it after asking", async () => {
    const nurse = await addJob();
    const schedule = await onSchedule([nurse]);
    await fetch("/api/payday-changes", { method: "POST", ...json({ scheduleId: schedule, jobId: nurse, outcome: "not-paid", from: "2026-12-24", through: "2026-12-24", note: "Payroll error" }) });
    const { region, card, user } = await openPayday(/^Payday · Registered Nurse · Not paid/);
    expect(card.getByText("Changed · Not paid")).toBeTruthy();
    expect(card.getByText("Why: Payroll error")).toBeTruthy();
    // Its one job is changed already: Edit changes it, so there's nothing new to start.
    expect(card.queryByRole("button", { name: "Change this payday…" })).toBeNull();

    await user.click(card.getByRole("button", { name: "✎ Edit" }));
    const asked = within(card.getByRole("group", { name: "Edit this change: what happened?" }));
    expect(asked.getByRole("button", { name: "Not paid" }).getAttribute("aria-pressed")).toBe("true");
    expect((card.getByRole("textbox", { name: /Why/ }) as HTMLTextAreaElement).value).toBe("Payroll error");
    await user.click(card.getByRole("button", { name: "Cancel" }));

    await user.click(card.getByRole("button", { name: "Remove this change" }));
    expect(card.getByText("Remove this change? The payday goes back to how the schedule makes it.")).toBeTruthy();
    await user.click(card.getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(await changes()).toEqual([]));
    await waitFor(() => expect(within(region).queryAllByRole("button", { name: /^Payday · Registered Nurse · Not paid/ })).toHaveLength(0));
  });

  it("covers a run of paydays when Not paid is for more than this one", async () => {
    await onSchedule([await addJob()]);
    const { card, user } = await openPayday();
    await user.click(card.getByRole("button", { name: "Change this payday…" }));
    await user.click(card.getByRole("button", { name: "Not paid" }));
    await user.click(card.getByRole("button", { name: "＋ Not paid for more than this payday" }));
    await user.click(card.getByRole("radio", { name: "This one and every one after" }));
    await user.click(card.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await changes()).toEqual([expect.objectContaining({ outcome: "not-paid", from: "2026-12-24", through: null })]));
  });

  it("moves a payday to another day for the whole schedule", async () => {
    await onSchedule([await addJob(), await addJob("Unit Clerk")]);
    const { region, card, user } = await openPayday(/^Payday · 2 jobs/);
    await user.click(card.getByRole("button", { name: "Change this payday…" }));
    await user.click(card.getByRole("button", { name: "Moved" }));
    expect(card.queryByRole("combobox", { name: "For" })).toBeNull();
    expect(card.getByText(/It moves Thu, Dec 24 for Registered Nurse and Unit Clerk/)).toBeTruthy();
    fireEvent.change(card.getByLabelText("The new day"), { target: { value: "2026-12-23" } });
    await user.click(card.getByRole("button", { name: "Save" }));
    expect(await within(region).findByRole("button", { name: "Wednesday, December 23, 1 item" })).toBeTruthy();
    expect(await changes()).toEqual([expect.objectContaining({ outcome: "moved", jobId: null, paidOn: "2026-12-23" })]);
  });

  it("asks which job when a payday pays more than one", async () => {
    const nurse = await addJob();
    const clerk = await addJob("Unit Clerk");
    await onSchedule([nurse, clerk]);
    const { card, user } = await openPayday(/^Payday · 2 jobs/);
    await user.click(card.getByRole("button", { name: "Change this payday…" }));
    await user.click(card.getByRole("button", { name: "Paid late" }));
    fireEvent.change(card.getByRole("combobox", { name: "For" }), { target: { value: clerk } });
    fireEvent.change(card.getByLabelText("The day it came"), { target: { value: "2026-12-28" } });
    await user.click(card.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await changes()).toEqual([expect.objectContaining({ outcome: "paid-late", jobId: clerk, paidOn: "2026-12-28" })]));
  });
});

describe("A payday change keeps Home's layout", () => {
  it("tells Home that Schedule is busy while a payday is being changed, so another window can't fold the form away", async () => {
    await onSchedule([await addJob()]);
    const busy = vi.fn();
    render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} onBusyChange={busy} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    const user = userEvent.setup();
    await user.click((await within(region).findAllByRole("button", { name: /^Payday · Registered Nurse/ }))[0]!);
    const card = within(await screen.findByRole("dialog", { name: /^Payday · Registered Nurse/ }));
    expect(busy).not.toHaveBeenLastCalledWith(true);
    await user.click(card.getByRole("button", { name: "Change this payday…" }));
    await waitFor(() => expect(busy).toHaveBeenLastCalledWith(true));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(busy).toHaveBeenLastCalledWith(false));
  });
});

describe("Changing a payday on a job's page", () => {
  it("marks a changed payday and opens it to change there too", async () => {
    const nurse = await addJob();
    const schedule = await onSchedule([nurse]);
    await fetch("/api/payday-changes", { method: "POST", ...json({ scheduleId: schedule, jobId: nurse, outcome: "not-paid", from: "2026-12-24", through: "2026-12-24", note: "Payroll error" }) });
    const role = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles.find((item) => item.id === nurse)!;
    render(<RolePayPeriods role={role} onEdit={vi.fn()} />);
    const next = within(await screen.findByRole("list", { name: "Coming up for this job" }));
    const row = await next.findByRole("button", { name: /Payday · pays for Dec 6 – Dec 19 · Not paid/ });
    const user = userEvent.setup();
    await user.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(await screen.findByText("Changed · Not paid")).toBeTruthy();
    expect(screen.getByText("Why: Payroll error")).toBeTruthy();
  });
});

async function jobPage(jobId: string) {
  const role = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles.find((item) => item.id === jobId)!;
  render(<RolePayPeriods role={role} onEdit={vi.fn()} />);
  return within(await screen.findByRole("list", { name: "Coming up for this job" }));
}
const post = (body: Record<string, unknown>) => fetch("/api/payday-changes", { method: "POST", ...json({ note: "", ...body }) });

describe("Review fixes for changing a payday", () => {
  it("shows a change a newer run covers, so it can still be changed or removed", async () => {
    const nurse = await addJob();
    const schedule = await onSchedule([nurse]);
    await post({ scheduleId: schedule, jobId: nurse, outcome: "paid-late", from: "2027-01-07", through: "2027-01-07", paidOn: "2027-01-08" });
    vi.setSystemTime(new Date(2026, 11, 19, 11, 0));
    await post({ scheduleId: schedule, jobId: nurse, outcome: "not-paid", from: "2026-12-24", through: null });
    const next = await jobPage(nurse);
    const user = userEvent.setup();
    await user.click(await next.findByRole("button", { name: /Payday · pays for Dec 20 – Jan 2 · Not paid/ }));
    expect(await screen.findByText("Changed · Not paid")).toBeTruthy();
    expect(screen.getByText("Changed · Paid late")).toBeTruthy();
    expect(screen.getByText("A newer change covers this payday.")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "✎ Edit" })).toHaveLength(2);
  });

  it("lets a payday inside a run take a change of its own, which wins", async () => {
    const nurse = await addJob();
    const schedule = await onSchedule([nurse]);
    await post({ scheduleId: schedule, jobId: nurse, outcome: "different-rate", rate: 26, from: "2026-12-24", through: null });
    vi.setSystemTime(new Date(2026, 11, 19, 11, 0));
    const next = await jobPage(nurse);
    const user = userEvent.setup();
    await user.click(await next.findByRole("button", { name: /Payday · pays for Jan 17 – Jan 30/ }));
    await user.click(await screen.findByRole("button", { name: "Change this payday…" }));
    await user.click(screen.getByRole("button", { name: "Not paid" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await next.findByRole("button", { name: /Payday · pays for Jan 17 – Jan 30 · Not paid/ })).toBeTruthy();
    expect(next.getByRole("button", { name: /Payday · pays for Jan 3 – Jan 16 · \$26\.00\/hr/ })).toBeTruthy();
  });

  it("puts the keyboard on the answers when the form opens, and Escape goes back to the payday", async () => {
    await onSchedule([await addJob()]);
    const { card, user } = await openPayday();
    await user.click(card.getByRole("button", { name: "Change this payday…" }));
    expect(document.activeElement).toBe(card.getByRole("button", { name: "Paid as expected" }));
    await user.keyboard("{Escape}");
    expect(card.queryByRole("group", { name: "What happened?" })).toBeNull();
    expect(document.activeElement).toBe(card.getByRole("button", { name: "Change this payday…" }));
  });

  it("keeps the card open while it asks whether to remove a change", async () => {
    const nurse = await addJob();
    const schedule = await onSchedule([nurse]);
    await post({ scheduleId: schedule, jobId: nurse, outcome: "not-paid", from: "2026-12-24", through: "2026-12-24" });
    const { card, user } = await openPayday(/^Payday · Registered Nurse · Not paid/);
    await user.click(card.getByRole("button", { name: "Remove this change" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: /^Payday · Registered Nurse · Not paid/ })).toBeTruthy();
  });

  it("keeps a moved payday's card open on its new day", async () => {
    await onSchedule([await addJob()]);
    const { card, user } = await openPayday();
    await user.click(card.getByRole("button", { name: "Change this payday…" }));
    await user.click(card.getByRole("button", { name: "Moved" }));
    fireEvent.change(card.getByLabelText("The new day"), { target: { value: "2026-12-23" } });
    await user.click(card.getByRole("button", { name: "Save" }));
    const moved = within(await screen.findByRole("dialog", { name: /^Payday · Registered Nurse · Moved/ }));
    expect(moved.getByText("Moved from Thu, Dec 24.")).toBeTruthy();
  });

  it("edits a run from any of its paydays with its own last payday, and keeps a job's change a job's", async () => {
    const nurse = await addJob();
    const schedule = await onSchedule([nurse]);
    await post({ scheduleId: schedule, jobId: nurse, outcome: "not-paid", from: "2026-12-24", through: "2027-01-21" });
    const next = await jobPage(nurse);
    const user = userEvent.setup();
    await user.click(await next.findByRole("button", { name: /Payday · pays for Jan 3 – Jan 16 · Not paid/ }));
    await user.click(await screen.findByRole("button", { name: "✎ Edit" }));
    expect((screen.getByRole("combobox", { name: "Last payday" }) as HTMLSelectElement).value).toBe("2027-01-21");
    expect(screen.queryByRole("button", { name: "Moved" })).toBeNull();
    const [before] = await changes();
    await user.type(screen.getByRole("textbox", { name: /Why/ }), "Payroll error");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await changes()).toEqual([expect.objectContaining({ id: before!.id, from: "2026-12-24", through: "2027-01-21", note: "Payroll error" })]));
  });

  it("names every job a move moves, from a job's page too", async () => {
    const nurse = await addJob();
    await onSchedule([nurse, await addJob("Unit Clerk")]);
    const next = await jobPage(nurse);
    const user = userEvent.setup();
    await user.click(await next.findByRole("button", { name: /Payday · pays for Dec 6 – Dec 19/ }));
    await user.click(await screen.findByRole("button", { name: "Change this payday…" }));
    await user.click(screen.getByRole("button", { name: "Moved" }));
    expect(screen.getByText(/It moves Thu, Dec 24 for Registered Nurse and Unit Clerk/)).toBeTruthy();
  });
});

describe("Second review fixes for changing a payday", () => {
  it("leaves a form opened again alone when the save before it finishes", async () => {
    await onSchedule([await addJob()]);
    const { card, user } = await openPayday();
    const app = globalThis.fetch;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/api/payday-changes") && init?.method === "POST") await held;
      return app(input, init);
    }) as typeof fetch;
    try {
      await user.click(card.getByRole("button", { name: "Change this payday…" }));
      await user.click(card.getByRole("button", { name: "Not paid" }));
      await user.click(card.getByRole("button", { name: "Save" }));
      await user.click(card.getByRole("button", { name: "Cancel" }));
      await user.click(card.getByRole("button", { name: "Change this payday…" }));
      await user.click(card.getByRole("button", { name: "Moved" }));
      release();
      await waitFor(async () => expect(await changes()).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(card.getByRole("button", { name: "Moved" }).getAttribute("aria-pressed")).toBe("true");
      expect(card.getByLabelText("The new day")).toBeTruthy();
    } finally {
      globalThis.fetch = app;
    }
  });

  it("clears the error once removing a change works on a second try", async () => {
    const nurse = await addJob();
    const schedule = await onSchedule([nurse]);
    await post({ scheduleId: schedule, jobId: nurse, outcome: "not-paid", from: "2026-12-24", through: "2026-12-24" });
    const { card, user } = await openPayday(/^Payday · Registered Nurse · Not paid/);
    server.failWhen((method, path) => method === "DELETE" && path.includes("/api/payday-changes/"));
    await user.click(card.getByRole("button", { name: "Remove this change" }));
    await user.click(card.getByRole("button", { name: "Remove" }));
    expect(await card.findByText("That change couldn't be removed. Try again.")).toBeTruthy();
    server.failWhen(null);
    await user.click(card.getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(await changes()).toEqual([]));
    expect(screen.queryByText("That change couldn't be removed. Try again.")).toBeNull();
  });

  it("still moves a payday for the schedule once its one job's payday is changed", async () => {
    const nurse = await addJob();
    const schedule = await onSchedule([nurse]);
    await post({ scheduleId: schedule, jobId: nurse, outcome: "not-paid", from: "2026-12-24", through: "2026-12-24" });
    const { card, user } = await openPayday(/^Payday · Registered Nurse · Not paid/);
    expect(card.queryByRole("button", { name: "Change this payday…" })).toBeNull();
    await user.click(card.getByRole("button", { name: "Move this payday…" }));
    const asked = within(card.getByRole("group", { name: "What happened?" }));
    expect(asked.getAllByRole("button").map((chip) => chip.textContent)).toEqual(["Moved"]);
    expect(asked.getByRole("button", { name: "Moved" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(card.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await changes()).toEqual([expect.objectContaining({ outcome: "not-paid" }), expect.objectContaining({ outcome: "moved", from: "2026-12-24", paidOn: "2026-12-23" })]));
  });
});
