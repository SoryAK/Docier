import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeScheduleSettings } from "./HomeScheduleSettings";
import { HomeSettings } from "./HomeSettings";
import { ScheduleCard } from "./ScheduleCard";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { editFromCard, scheduleFirstLoaded } from "./test/schedule-view";

let server: ReturnType<typeof useRealApp>;
const FILTER_KEY = "docier:schedule-filter";
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 14, 10, 0));
  stubBrowser();
  server = useRealApp();
  window.localStorage.removeItem(FILTER_KEY);
});
afterEach(() => {
  cleanup();
  server.close();
  window.localStorage.removeItem(FILTER_KEY);
  vi.useRealTimers();
});

const TODAY = new Date(2026, 11, 14);
const json = (body: unknown) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function addJob(title: string): Promise<string> {
  const response = await fetch("/api/work-map/roles", { method: "POST", ...json({ kind: "job", title, organization: "Penn Medicine", startDate: "2023-01-09", isCurrent: true }) });
  return ((await response.json()) as { role: { id: string } }).role.id;
}
async function addSchedule(body: Record<string, unknown>): Promise<string> {
  const response = await fetch("/api/pay-schedules", { method: "POST", ...json(body) });
  return ((await response.json()) as { schedule: { id: string } }).schedule.id;
}
const setPay = (id: string, compensation: Record<string, unknown>) => fetch(`/api/work-map/roles/${id}/pay`, { method: "PUT", ...json({ compensation }) });
const BIWEEKLY = { name: "Penn biweekly", kind: "biweekly", periodStart: "2026-12-06" };

/** A nurse paid every two weeks, with a night shift on Dec 15. */
async function nurseOnSchedule(): Promise<{ nurse: string; schedule: string }> {
  const nurse = await addJob("Registered Nurse");
  const schedule = await addSchedule(BIWEEKLY);
  await setPay(nurse, { amount: 24.5, payType: "hourly", payScheduleId: schedule });
  await fetch(`/api/work-map/roles/${nurse}/work-setup`, { method: "PUT", ...json({ shifts: [{ name: "Night", start: "19:00", end: "07:00" }] }) });
  await fetch(`/api/roles/${nurse}/shifts`, { method: "POST", ...json({ day: "2026-12-15", start: "19:00", end: "07:00", name: "Night", note: "" }) });
  return { nurse, schedule };
}

async function showCard() {
  render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
  return screen.findByRole("region", { name: "Schedule" });
}

describe("Paydays on Schedule", () => {
  it("shows the payday on its day and in Coming up", async () => {
    await nurseOnSchedule();
    const region = await showCard();
    const [row] = await within(region).findAllByRole("button", { name: "Payday · Registered Nurse, Penn biweekly, payday" });
    expect(row!.className).toContain("is-pay");
    expect(within(region).getByRole("button", { name: "Thursday, December 24, 1 item" })).toBeTruthy();
  });

  it("lists Pay in the Filter, shows only paydays when it alone is ticked, and keeps that the next time", async () => {
    await nurseOnSchedule();
    const region = await showCard();
    const user = userEvent.setup();
    await within(region).findAllByRole("button", { name: /^Payday · Registered Nurse/ });
    await user.click(within(region).getByRole("button", { name: "Filter" }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /^Pay/ }));
    await user.keyboard("{Escape}");
    expect(within(region).queryByText("Night")).toBeNull();
    expect(within(region).getAllByRole("button", { name: /^Payday · Registered Nurse/ }).length).toBeGreaterThan(0);
    cleanup();
    const again = await showCard();
    await within(again).findAllByRole("button", { name: /^Payday · Registered Nurse/ });
    expect(within(again).getByRole("button", { name: "Filter, 1 on" })).toBeTruthy();
    expect(within(again).queryByText("Night")).toBeNull();
  });

  it("changes a shift, with its overlap and rest checks, while a job is on a pay schedule", async () => {
    await nurseOnSchedule();
    const region = await showCard();
    const user = userEvent.setup();
    await scheduleFirstLoaded(region);
    await user.click(within(region).getAllByRole("button", { name: /^Night, Penn Medicine/ })[0]!);
    await editFromCard(user);
    expect(await screen.findByRole("dialog", { name: /shift/i })).toBeTruthy();
  });

  it("names a past job that has only paydays in the Filter", async () => {
    const clerk = await addJob("Unit Clerk");
    await fetch(`/api/work-map/roles/${clerk}`, { method: "PUT", ...json({ kind: "job", title: "Unit Clerk", organization: "Penn Medicine", startDate: "2023-01-09", endDate: "2026-06", isCurrent: false }) });
    const schedule = await addSchedule(BIWEEKLY);
    await setPay(clerk, { amount: 20, payType: "hourly", payScheduleId: schedule });
    const region = await showCard();
    const user = userEvent.setup();
    await scheduleFirstLoaded(region);
    await user.click(within(region).getByRole("button", { name: "Filter" }));
    expect(await screen.findByRole("menuitemradio", { name: /^Unit Clerk · Penn Medicine/ })).toBeTruthy();
  });

  it("opens to the days it pays for and the jobs it pays, and is changed in pay settings", async () => {
    await nurseOnSchedule();
    const region = await showCard();
    const user = userEvent.setup();
    await user.click((await within(region).findAllByRole("button", { name: /^Payday · Registered Nurse/ }))[0]!);
    const card = within(await screen.findByRole("dialog", { name: "Payday · Registered Nurse" }));
    expect(card.getByText("Thu, Dec 24")).toBeTruthy();
    expect(card.getByText("Pays for Dec 6 – Dec 19")).toBeTruthy();
    expect(card.getByText("Registered Nurse · Penn Medicine")).toBeTruthy();
    expect(card.getByText("Penn biweekly, every two weeks")).toBeTruthy();
    expect(card.getByText("Change it in the job's pay settings, or in Schedule's settings.")).toBeTruthy();
    expect(card.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(card.queryByRole("button", { name: "Delete" })).toBeNull();
  });
});

describe("Pay schedules in Schedule's settings", () => {
  it("lists each schedule with the jobs it pays", async () => {
    await nurseOnSchedule();
    await addSchedule({ name: "Side gig", kind: "monthly", monthDays: [1] });
    render(<HomeScheduleSettings />);
    const card = within(await screen.findByRole("region", { name: "Pay schedules" }));
    expect(await card.findByText("Penn biweekly")).toBeTruthy();
    expect(card.getByText("Every two weeks · used by Registered Nurse")).toBeTruthy();
    expect(card.getByText("Monthly · no job uses it")).toBeTruthy();
  });

  it("adds, changes and removes a schedule there, with the same fields as pay settings", async () => {
    await nurseOnSchedule();
    render(<HomeScheduleSettings />);
    const card = within(await screen.findByRole("region", { name: "Pay schedules" }));
    const user = userEvent.setup();
    await card.findByText("Penn biweekly");

    await user.click(card.getByRole("button", { name: "New pay schedule…" }));
    const box = within(card.getByRole("group", { name: "New pay schedule" }));
    await user.type(box.getByRole("textbox", { name: "Name" }), "Side gig");
    await user.click(box.getByRole("combobox", { name: "How often" }));
    await user.click(await screen.findByRole("option", { name: "Monthly" }));
    await user.type(box.getByRole("spinbutton", { name: "Day of the month" }), "1");
    await user.tab();
    await user.click(box.getByRole("button", { name: "Save schedule" }));
    expect(await card.findByText("Monthly · no job uses it")).toBeTruthy();

    await user.click(card.getByRole("button", { name: "Edit Penn biweekly" }));
    const edit = within(card.getByRole("group", { name: "Change Penn biweekly" }));
    expect((edit.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Penn biweekly");
    await user.click(edit.getByRole("button", { name: "Cancel" }));

    await user.click(card.getByRole("button", { name: "Remove Penn biweekly" }));
    const ask = within(card.getByRole("group", { name: "Remove Penn biweekly?" }));
    expect(ask.getByText("Used by 1 job: Registered Nurse. It'll keep paying every two weeks, with no dates.")).toBeTruthy();
    await user.click(ask.getByRole("button", { name: "Remove schedule" }));
    await waitFor(() => expect(card.queryByText("Penn biweekly")).toBeNull());
    const left = (await (await fetch("/api/pay-schedules")).json()) as { schedules: Array<{ name: string }> };
    expect(left.schedules.map((item) => item.name)).toEqual(["Side gig"]);
  });

  it("comes after Save, since each change to a pay schedule is kept at once", async () => {
    render(<HomeScheduleSettings />);
    const card = await screen.findByRole("region", { name: "Pay schedules" });
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is found by searching Settings for pay", async () => {
    render(<HomeSettings open profile={{ name: "", headline: "", bio: "" } as never} onClose={() => {}} onProfileSaved={() => {}} />);
    const user = userEvent.setup();
    await user.type(await screen.findByRole("combobox", { name: "Search settings" }), "pay");
    expect(await screen.findByRole("option", { name: /Pay schedules/ })).toBeTruthy();
  });

  it("says when there are none yet", async () => {
    render(<HomeScheduleSettings />);
    const card = within(await screen.findByRole("region", { name: "Pay schedules" }));
    expect(await card.findByText("No pay schedules yet. A job's pay settings can pick one once it's here.")).toBeTruthy();
  });
});
