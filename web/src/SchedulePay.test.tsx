import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeScheduleSettings } from "./HomeScheduleSettings";
import { HomeSettings } from "./HomeSettings";
import { PaySchedulesSettings } from "./PaySchedulesSettings";
import { ScheduleCard } from "./ScheduleCard";
import { usePaySchedules } from "./pay-schedules-store";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { chooseView, editFromCard, scheduleFirstLoaded } from "./test/schedule-view";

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

describe("Review fixes for paydays and pay schedules", () => {
  /** Holds each matching request before it reaches the app, sending it only once it is let go. */
  function holdUnsent(match: (method: string, path: string) => boolean) {
    const real = globalThis.fetch;
    const waiting: Array<() => void> = [];
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (!match(init?.method ?? "GET", String(input))) return real(input, init);
      return new Promise<Response>((resolve) => waiting.push(() => resolve(real(input, init))));
    }) as typeof fetch;
    return {
      count: () => waiting.length,
      let: (index: number) => waiting[index]!(),
      done: () => {
        globalThis.fetch = real;
      },
    };
  }
  const addTask = (title: string, dueOn: string) => fetch("/api/plans", { method: "POST", ...json({ title: "Plan", horizon: "90 days", tasks: [{ title, dueOn }] }) });

  it("opens every item on a crowded day of the week, the payday too", async () => {
    await nurseOnSchedule();
    await addTask("A", "2027-01-07");
    await addTask("B", "2027-01-07");
    const region = await showCard();
    await scheduleFirstLoaded(region);
    await chooseView(region, "Week");
    const user = userEvent.setup();
    for (let i = 0; i < 3; i++) await user.click(within(region).getByRole("button", { name: "Next week" }));
    await user.click(await within(region).findByRole("button", { name: "1 more on Thursday, January 7" }));
    expect(await within(region).findByRole("heading", { name: "Thursday, January 7" })).toBeTruthy();
    expect(within(region).getByRole("button", { name: /^Payday · Registered Nurse/ })).toBeTruthy();
  });

  it("keeps the paydays it has when they can't be loaded again, and says so", async () => {
    await nurseOnSchedule();
    const { rerender } = render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} refreshKey={0} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    await within(region).findAllByRole("button", { name: /^Payday · Registered Nurse/ });
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/pay-schedules"));
    rerender(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} refreshKey={1} />);
    expect(await within(region).findByText("Paydays couldn't be refreshed.")).toBeTruthy();
    expect(within(region).getAllByRole("button", { name: /^Payday · Registered Nurse/ }).length).toBeGreaterThan(0);
  });

  it("says when the pay schedules can't be loaded, with a way to try again", async () => {
    await nurseOnSchedule();
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/pay-schedules"));
    render(<PaySchedulesSettings />);
    const card = within(await screen.findByRole("region", { name: "Pay schedules" }));
    expect(await card.findByText("Your pay schedules couldn't be loaded.")).toBeTruthy();
    server.failWhen(() => false);
    await userEvent.setup().click(card.getByRole("button", { name: "Try again" }));
    expect(await card.findByText("Penn biweekly")).toBeTruthy();
  });

  it("tells Schedule about a schedule saved after its editor closed, and leaves the editor open since", async () => {
    await nurseOnSchedule();
    const changed = vi.fn();
    render(<PaySchedulesSettings onChanged={changed} />);
    const card = within(await screen.findByRole("region", { name: "Pay schedules" }));
    const user = userEvent.setup();
    await card.findByText("Penn biweekly");
    const held = holdUnsent((method, path) => method === "POST" && path.endsWith("/api/pay-schedules"));
    await user.click(card.getByRole("button", { name: "New pay schedule…" }));
    const box = within(card.getByRole("group", { name: "New pay schedule" }));
    await user.type(box.getByRole("textbox", { name: "Name" }), "Side gig");
    fireEvent.change(box.getByLabelText("Period start"), { target: { value: "2026-12-06" } });
    await user.click(box.getByRole("button", { name: "Save schedule" }));
    await user.click(card.getByRole("button", { name: "Edit Penn biweekly" }));
    held.let(0);
    held.done();
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(await card.findByText("Every two weeks · no job uses it")).toBeTruthy();
    expect(card.getByRole("group", { name: "Change Penn biweekly" })).toBeTruthy();
  });

  it("says a schedule couldn't be saved even when its editor closed before the answer", async () => {
    await nurseOnSchedule();
    render(<PaySchedulesSettings />);
    const card = within(await screen.findByRole("region", { name: "Pay schedules" }));
    const user = userEvent.setup();
    await card.findByText("Penn biweekly");
    const held = holdUnsent((method, path) => method === "POST" && path.endsWith("/api/pay-schedules"));
    await user.click(card.getByRole("button", { name: "New pay schedule…" }));
    const box = within(card.getByRole("group", { name: "New pay schedule" }));
    await user.type(box.getByRole("textbox", { name: "Name" }), "Penn biweekly");
    await user.click(box.getByRole("button", { name: "Save schedule" }));
    await user.click(card.getByRole("button", { name: "Edit Penn biweekly" }));
    held.let(0);
    held.done();
    expect(await card.findByText("The new pay schedule Penn biweekly wasn't saved. Open New pay schedule… to try again.")).toBeTruthy();
  });

  it("leaves an editor opened while another schedule was being removed", async () => {
    await nurseOnSchedule();
    await addSchedule({ name: "Side gig", kind: "monthly", monthDays: [1] });
    render(<PaySchedulesSettings />);
    const card = within(await screen.findByRole("region", { name: "Pay schedules" }));
    const user = userEvent.setup();
    await card.findByText("Side gig");
    const held = holdUnsent((method) => method === "DELETE");
    await user.click(card.getByRole("button", { name: "Remove Side gig" }));
    await user.click(within(card.getByRole("group", { name: "Remove Side gig?" })).getByRole("button", { name: "Remove schedule" }));
    await waitFor(() => expect(held.count()).toBe(1));
    await user.click(card.getByRole("button", { name: "Edit Penn biweekly" }));
    held.let(0);
    held.done();
    await waitFor(() => expect(card.queryByText("Side gig")).toBeNull());
    expect(card.getByRole("group", { name: "Change Penn biweekly" })).toBeTruthy();
  });

  it("keeps what is typed in an editor when the list moves its row", async () => {
    await nurseOnSchedule();
    render(<PaySchedulesSettings />);
    const card = within(await screen.findByRole("region", { name: "Pay schedules" }));
    const user = userEvent.setup();
    await card.findByText("Penn biweekly");
    await user.click(card.getByRole("button", { name: "Edit Penn biweekly" }));
    const name = within(card.getByRole("group", { name: "Change Penn biweekly" })).getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    await user.type(name, " nights");
    // Another list adds a schedule that sorts first, moving this row down.
    const other = renderHook(() => usePaySchedules());
    await waitFor(() => expect(other.result.current.loaded).toBe(true));
    await act(() => other.result.current.save({ name: "Aa first", kind: "monthly", periodStart: "", monthDays: [1], everyDays: null, paydayAfter: 0, weekend: "friday-before" }));
    await card.findByText("Aa first");
    const kept = within(card.getByRole("group", { name: "Change Penn biweekly" })).getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(kept.value).toBe("Penn biweekly nights");
  });
it("shows the schedule while paydays are still on their way", async () => {
    await nurseOnSchedule();
    const held = holdUnsent((method, path) => method === "GET" && path.endsWith("/api/pay-schedules"));
    const region = await showCard();
    await scheduleFirstLoaded(region);
    expect(within(region).getAllByRole("button", { name: /^Night, Penn Medicine/ }).length).toBeGreaterThan(0);
    expect(within(region).queryByRole("button", { name: /^Payday · Registered Nurse/ })).toBeNull();
    held.done();
    for (let i = 0; i < held.count(); i++) held.let(i);
    expect((await within(region).findAllByRole("button", { name: /^Payday · Registered Nurse/ })).length).toBeGreaterThan(0);
  });

  it("says which jobs use a schedule aren't known while the list couldn't be loaded", async () => {
    await nurseOnSchedule();
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/pay-schedules"));
    render(<PaySchedulesSettings />);
    const card = within(await screen.findByRole("region", { name: "Pay schedules" }));
    await card.findByText("Your pay schedules couldn't be loaded.");
    const user = userEvent.setup();
    await user.click(card.getByRole("button", { name: "New pay schedule…" }));
    const box = within(card.getByRole("group", { name: "New pay schedule" }));
    await user.type(box.getByRole("textbox", { name: "Name" }), "Side gig");
    fireEvent.change(box.getByLabelText("Period start"), { target: { value: "2026-12-06" } });
    await user.click(box.getByRole("button", { name: "Save schedule" }));
    expect(await card.findByText("Every two weeks · usage not loaded yet")).toBeTruthy();
    expect(card.queryByText(/no job uses it/)).toBeNull();
  });

  it("still says a save failed after Home settings were left and opened again", async () => {
    await nurseOnSchedule();
    const first = render(<PaySchedulesSettings />);
    const card = within(await screen.findByRole("region", { name: "Pay schedules" }));
    const user = userEvent.setup();
    await card.findByText("Penn biweekly");
    const held = holdUnsent((method, path) => method === "POST" && path.endsWith("/api/pay-schedules"));
    await user.click(card.getByRole("button", { name: "New pay schedule…" }));
    const box = within(card.getByRole("group", { name: "New pay schedule" }));
    await user.type(box.getByRole("textbox", { name: "Name" }), "Penn biweekly");
    await user.click(box.getByRole("button", { name: "Save schedule" }));
    first.unmount();
    held.let(0);
    held.done();
    render(<PaySchedulesSettings />);
    const again = within(await screen.findByRole("region", { name: "Pay schedules" }));
    expect(await again.findByText("The new pay schedule Penn biweekly wasn't saved. Open New pay schedule… to try again.")).toBeTruthy();
  });
});
