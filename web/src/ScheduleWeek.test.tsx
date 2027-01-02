import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScheduleCard } from "./ScheduleCard";
import { send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { chooseView, scheduleFirstLoaded } from "./test/schedule-view";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
});
afterEach(() => {
  cleanup();
  server.close();
});

const TODAY = new Date(2026, 11, 14);
const NAMED = [
  { name: "Night", start: "19:00", end: "07:00" },
  { name: "Day", start: "07:00", end: "19:00" },
];

async function seedRole(): Promise<string> {
  const added = await send("POST", "/api/work-map/roles", {
    kind: "job",
    title: "Nurse",
    organization: "Penn Medicine",
    startDate: "2022-03-01",
    isCurrent: true,
  });
  const role = ((await added.json()) as { role: { id: string } }).role.id;
  await send("PUT", `/api/work-map/roles/${role}/work-setup`, { shifts: NAMED });
  return role;
}

async function addShifts(role: string, body: Record<string, unknown>) {
  await send("POST", `/api/roles/${role}/shifts`, { start: "19:00", end: "07:00", name: "Night", note: "", ...body });
}

async function addTask(title: string, dueOn: string) {
  await send("POST", "/api/plans", { title: "Plan", horizon: "90 days", tasks: [{ title, dueOn }] });
}

async function showWeek() {
  render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
  const region = await screen.findByRole("region", { name: "Schedule" });
  await within(region).findByRole("heading", { name: "Schedule" });
  await scheduleFirstLoaded(region);
  await chooseView(region, "Week");
  return region;
}

const rowOf = (region: HTMLElement, name: RegExp | string) => within(region).getByRole("group", { name });

describe("the view menu", () => {
  it("is one button that names the view, with Week and Month in its menu", async () => {
    render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    await scheduleFirstLoaded(region);
    expect(within(region).queryByRole("radiogroup", { name: "View" })).toBeNull();
    const trigger = within(region).getByRole("button", { name: "View: Month" });
    expect(trigger.textContent).toContain("Month");
    fireEvent.click(trigger);
    expect((await screen.findByRole("menuitemradio", { name: "Month" })).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menuitemradio", { name: "Week" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Week" }));
    expect(await within(region).findByRole("button", { name: "View: Week" })).toBeTruthy();
    expect(within(region).getByRole("heading", { name: "13 – 19 Dec" })).toBeTruthy();
  });

  it("keeps focus on the view button after switching, both ways", async () => {
    // The card remembers the last view; this test starts from Month.
    window.localStorage.removeItem("docier:schedule-view");
    render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    await scheduleFirstLoaded(region);
    const pick = async (from: string, to: string) => {
      const trigger = within(region).getByRole("button", { name: `View: ${from}` });
      trigger.focus();
      fireEvent.click(trigger);
      fireEvent.click(await screen.findByRole("menuitemradio", { name: to }));
      const now = await within(region).findByRole("button", { name: `View: ${to}` });
      await waitFor(() => expect(document.activeElement).toBe(now));
    };
    await pick("Month", "Week");
    await pick("Week", "Month");
  });

  it("switches by keyboard alone and keeps focus on the view button, both ways", async () => {
    // The card remembers the last view; this test starts from Month.
    window.localStorage.removeItem("docier:schedule-view");
    render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    await waitFor(() => expect(within(region).queryByText(/^Nothing scheduled|Coming up/)).toBeTruthy());
    const user = userEvent.setup();
    const pick = async (from: string, to: string) => {
      within(region).getByRole("button", { name: `View: ${from}` }).focus();
      await user.keyboard("{Enter}");
      await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("menuitemradio"));
      // Arrow keys walk the menu to the view wanted; Enter chooses it.
      for (let step = 0; step < 4 && document.activeElement?.textContent?.trim() !== to; step++) await user.keyboard("{ArrowDown}");
      expect(document.activeElement?.textContent?.trim()).toBe(to);
      await user.keyboard("{Enter}");
      const now = await within(region).findByRole("button", { name: `View: ${to}` });
      await waitFor(() => expect(document.activeElement).toBe(now));
    };
    await pick("Month", "Week");
    await pick("Week", "Month");
  });
});

describe("the Week view", () => {
  it("switches to Week and remembers it", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    const region = await showWeek();
    expect(within(region).getByRole("heading", { name: "13 – 19 Dec" })).toBeTruthy();
    expect(within(region).queryByRole("grid")).toBeNull();
    expect(window.localStorage.getItem("docier:schedule-view")).toBe("week");
    cleanup();
    render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    expect(await screen.findByRole("heading", { name: "13 – 19 Dec" })).toBeTruthy();
  });

  it("draws a night shift across two days", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    const region = await showWeek();
    const tue = rowOf(region, "Tuesday, December 15: Night 19:00–07:00");
    expect(within(tue).getByRole("button", { name: "Night, Penn Medicine, 19:00–07:00" })).toBeTruthy();
    const wed = rowOf(region, /^Wednesday, December 16/);
    const cont = within(wed).getByRole("button", { name: "Night, Penn Medicine, until 07:00" });
    expect(cont.textContent).toContain("→ 07:00");
    expect(wed.getAttribute("aria-label")).toContain("Night until 07:00");
    expect(wed.getAttribute("aria-label")).not.toContain("nothing scheduled");
  });

  it("marks clashes rust", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    await addShifts(role, { day: "2026-12-15", start: "21:00", end: "23:00", name: "Late" });
    const region = await showWeek();
    const tue = rowOf(region, /^Tuesday, December 15/);
    const bars = within(tue).getAllByRole("button");
    expect(bars.length).toBe(2);
    for (const bar of bars) expect(bar.className).toContain("is-clash");
    // Not by colour alone: each bar says it overlaps, and shows a mark.
    expect(within(tue).getByRole("button", { name: "Late, Penn Medicine, 21:00–23:00, overlaps another shift" })).toBeTruthy();
    for (const bar of bars) expect(bar.querySelector(".sched-clash-mark")).toBeTruthy();
    const wed = rowOf(region, /^Wednesday, December 16/);
    expect(within(wed).getByRole("button", { name: "Night, Penn Medicine, until 07:00, overlaps another shift" })).toBeTruthy();
  });

  it("keeps the clash mark beside the title when the bar also has a rest mark", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15", start: "07:00", end: "15:00", name: "Early" });
    await addShifts(role, { day: "2026-12-15", start: "17:00", end: "23:00", name: "Late" });
    await addShifts(role, { day: "2026-12-15", start: "20:00", end: "22:00", name: "Cover" });
    const region = await showWeek();
    const tue = rowOf(region, /^Tuesday, December 15/);
    const late = within(tue).getByRole("button", { name: /^Late, .*overlaps another shift$/ });
    expect(late.className).toContain("has-rest");
    // The rest dot sits over the bar's left edge; the mark rides in the title, which steps past it.
    expect(late.lastElementChild?.querySelector(".sched-clash-mark")).toBeTruthy();
  });

  it("stacks two shifts at the same time in their own lanes, so each can be clicked", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15", start: "07:00", end: "19:00", name: "Day" });
    await addShifts(role, { day: "2026-12-15", start: "07:00", end: "19:00", name: "Cover" });
    const region = await showWeek();
    const tue = rowOf(region, /^Tuesday, December 15/);
    const [first, second] = within(tue).getAllByRole("button");
    expect(first.style.top).not.toBe(second.style.top);
    expect((first.parentElement as HTMLElement).style.height).toBe("3rem");
  });

  it("puts a task as a dot that opens it", async () => {
    await seedRole();
    await addTask("Renew licence", "2026-12-16");
    const region = await showWeek();
    const wed = rowOf(region, /^Wednesday, December 16/);
    fireEvent.click(within(wed).getByRole("button", { name: "Renew licence" }));
    // It opens to read; Edit changes it.
    expect(await screen.findByRole("dialog", { name: "Renew licence" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(await screen.findByText("Edit task")).toBeTruthy();
  });

  it("keeps a busy day to two dots and a count", async () => {
    await seedRole();
    await send("POST", "/api/plans", {
      title: "Plan",
      horizon: "90 days",
      tasks: ["A", "B", "C", "D"].map((t) => ({ title: `Task ${t}`, dueOn: "2026-12-16" })),
    });
    const region = await showWeek();
    const wed = rowOf(region, /^Wednesday, December 16/);
    // Two dots, and the count, which lists the whole day.
    expect(within(wed).getAllByRole("button")).toHaveLength(3);
    expect(within(wed).getByRole("button", { name: "2 more on Wednesday, December 16" }).textContent).toBe("+2");
    expect(wed.getAttribute("aria-label")).toContain("Task D");
  });

  it("moves a week at a time", async () => {
    await seedRole();
    const region = await showWeek();
    fireEvent.click(within(region).getByRole("button", { name: "Next week" }));
    expect(within(region).getByRole("heading", { name: "20 – 26 Dec" })).toBeTruthy();
    fireEvent.click(within(region).getByRole("button", { name: "Previous week" }));
    fireEvent.click(within(region).getByRole("button", { name: "Previous week" }));
    expect(within(region).getByRole("heading", { name: "6 – 12 Dec" })).toBeTruthy();
  });

  it("names an empty day", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    const region = await showWeek();
    expect(rowOf(region, "Thursday, December 17: nothing scheduled")).toBeTruthy();
  });

  it("follows the filter", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    await addTask("Renew licence", "2026-12-16");
    const region = await showWeek();
    const user = userEvent.setup();
    const inWeek = () => within(region).getAllByRole("group");
    const only = async (kind: string, unticking?: string) => {
      await user.click(within(region).getByRole("button", { name: /^Filter/ }));
      if (unticking) await user.click(await screen.findByRole("menuitemcheckbox", { name: new RegExp(`^${unticking}`) }));
      await user.click(await screen.findByRole("menuitemcheckbox", { name: new RegExp(`^${kind}`) }));
      await user.keyboard("{Escape}");
    };
    await only("Tasks");
    expect(inWeek().flatMap((g) => within(g).queryAllByRole("button", { name: /Night/ }))).toHaveLength(0);
    expect(inWeek().flatMap((g) => within(g).queryAllByRole("button", { name: "Renew licence" }))).toHaveLength(1);
    await only("Shifts", "Tasks");
    expect(inWeek().flatMap((g) => within(g).queryAllByRole("button", { name: "Renew licence" }))).toHaveLength(0);
    expect(inWeek().flatMap((g) => within(g).queryAllByRole("button", { name: /Night/ })).length).toBeGreaterThan(0);
  });

  it("keeps Coming up under the week", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    const region = await showWeek();
    expect(within(region).getByText("Coming up")).toBeTruthy();
  });

  it("bolds today", async () => {
    await seedRole();
    const region = await showWeek();
    expect(rowOf(region, /^Monday, December 14/).className).toContain("is-today");
    expect(rowOf(region, /^Tuesday, December 15/).className).not.toContain("is-today");
  });

  it("moves to the new week when the day changes", async () => {
    await seedRole();
    const region = await showWeek();
    expect(within(region).getByRole("heading", { name: "13 – 19 Dec" })).toBeTruthy();
    cleanup();
    // The same Home a week on: the week holding the new today shows.
    render(<ScheduleCard today={new Date(2026, 11, 21)} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    const later = await screen.findByRole("region", { name: "Schedule" });
    expect(await within(later).findByRole("heading", { name: "20 – 26 Dec" })).toBeTruthy();
  });

  it("follows today past midnight when it was showing today's week", async () => {
    await seedRole();
    const view = render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    await scheduleFirstLoaded(region);
    await chooseView(region, "Week");
    view.rerender(<ScheduleCard today={new Date(2026, 11, 20)} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    expect(await within(region).findByRole("heading", { name: "20 – 26 Dec" })).toBeTruthy();
  });
});
