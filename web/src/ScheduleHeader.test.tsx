import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  server.close();
});

// A Monday.
const TODAY = new Date(2026, 11, 14);

async function showCard(applying = false) {
  render(<ScheduleCard today={TODAY} canAddApplicationItems={applying} onOpenOpportunities={() => {}} />);
  const region = await screen.findByRole("region", { name: "Schedule" });
  await scheduleFirstLoaded(region);
  return region;
}

async function seedShift(day: string) {
  const added = await send("POST", "/api/work-map/roles", { kind: "job", title: "Nurse", organization: "Penn Medicine", startDate: "2022-03-01", isCurrent: true });
  const role = ((await added.json()) as { role: { id: string } }).role.id;
  await send("POST", `/api/roles/${role}/shifts`, { day, start: "07:00", end: "19:00", name: "Day", note: "" });
}

const today = (region: HTMLElement) => within(region).getByRole("button", { name: "Back to today" }) as HTMLButtonElement;

describe("Schedule's header", () => {
  it("steps a month, and Today brings it back", async () => {
    const region = await showCard();
    expect(today(region).disabled).toBe(true);
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Next month" }));
    expect(within(region).getByRole("heading", { name: "January 2027" })).toBeTruthy();
    expect(today(region).disabled).toBe(false);
    await user.click(today(region));
    expect(within(region).getByRole("heading", { name: "December 2026" })).toBeTruthy();
    expect(today(region).disabled).toBe(true);
  });

  it("steps a week, and Today brings it back", async () => {
    const region = await showCard();
    await chooseView(region, "Week");
    const user = userEvent.setup();
    expect(today(region).disabled).toBe(true);
    await user.click(within(region).getByRole("button", { name: "Next week" }));
    expect(within(region).getByRole("heading", { name: "20 – 26 Dec" })).toBeTruthy();
    expect(today(region).disabled).toBe(false);
    await user.click(today(region));
    expect(within(region).getByRole("heading", { name: "13 – 19 Dec" })).toBeTruthy();
    expect(today(region).disabled).toBe(true);
    // Today turned itself off; the keyboard goes to the period's name beside it.
    expect(document.activeElement).toBe(within(region).getByRole("button", { name: "13 – 19 Dec" }));
  });

  it("steps a year, and Today brings it back", async () => {
    const region = await showCard();
    await chooseView(region, "Year");
    const user = userEvent.setup();
    expect(within(region).getByRole("heading", { name: "2026" })).toBeTruthy();
    expect(today(region).disabled).toBe(true);
    await user.click(within(region).getByRole("button", { name: "Next year" }));
    expect(within(region).getByRole("heading", { name: "2027" })).toBeTruthy();
    expect(today(region).disabled).toBe(false);
    await user.click(today(region));
    expect(within(region).getByRole("heading", { name: "2026" })).toBeTruthy();
    expect(today(region).disabled).toBe(true);
  });

  it("offers Week, Month and Year, and remembers the pick", async () => {
    const region = await showCard();
    await userEvent.setup().click(within(region).getByRole("button", { name: "View: Month" }));
    expect((await screen.findAllByRole("menuitemradio")).map((item) => item.textContent)).toEqual(["Week", "Month", "Year"]);
    await userEvent.setup().click(screen.getByRole("menuitemradio", { name: "Year" }));
    expect(window.localStorage.getItem("docier:schedule-view")).toBe("year");
  });

  it("Today returns to today without saving the view, so a choice made in another window stays", async () => {
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Next month" }));
    // Another window chose Week meanwhile.
    window.localStorage.setItem("docier:schedule-view", "week");
    await user.click(today(region));
    expect(within(region).getByRole("heading", { name: "December 2026" })).toBeTruthy();
    expect(window.localStorage.getItem("docier:schedule-view")).toBe("week");
  });

  it("Add opens on Event, with Shift and Task; interviews and offers are added on their application", async () => {
    for (const applying of [false, true]) {
      const region = await showCard(applying);
      const user = userEvent.setup();
      const add = within(region).getByRole("button", { name: "Add to schedule" });
      await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false));
      await user.click(add);
      const dialog = await screen.findByRole("dialog", { name: "New event" });
      expect(within(dialog).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Event", "Shift", "Task"]);
      expect(screen.queryByRole("button", { name: "Interview" })).toBeNull();
      cleanup();
    }
  });
});

describe("what follows the period on show", () => {
  it("drops a picked day when the calendar steps or changes view", async () => {
    await seedShift("2026-12-15");
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: /^Tuesday, December 15, 1 item/ }));
    expect(within(region).getByRole("heading", { name: "Tuesday, December 15" })).toBeTruthy();
    await user.click(within(region).getByRole("button", { name: "Next month" }));
    expect(within(region).queryByRole("heading", { name: "Tuesday, December 15" })).toBeNull();
    await user.click(today(region));
    expect(within(region).getByRole("button", { name: /^Tuesday, December 15, 1 item/ }).getAttribute("aria-pressed")).toBe("false");
    await user.click(within(region).getByRole("button", { name: /^Tuesday, December 15, 1 item/ }));
    await chooseView(region, "Week");
    expect(within(region).queryByRole("heading", { name: "Tuesday, December 15" })).toBeNull();
  });

  it("drops a picked day when Home stays open into the next month, and keeps it within the same month", async () => {
    await seedShift("2026-12-15");
    const view = render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    await scheduleFirstLoaded(region);
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: /^Tuesday, December 15, 1 item/ }));
    expect(within(region).getByRole("heading", { name: "Tuesday, December 15" })).toBeTruthy();
    // Past midnight, still December: the picked day stays.
    view.rerender(<ScheduleCard today={new Date(2026, 11, 16)} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    expect(within(region).getByRole("heading", { name: "December 2026" })).toBeTruthy();
    expect(within(region).getByRole("heading", { name: "Tuesday, December 15" })).toBeTruthy();
    // Past midnight into January: the calendar follows today and the December day goes.
    view.rerender(<ScheduleCard today={new Date(2027, 0, 1)} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    expect(await within(region).findByRole("heading", { name: "January 2027" })).toBeTruthy();
    expect(within(region).queryByRole("heading", { name: "Tuesday, December 15" })).toBeNull();
  });

  it("shows this week's hours only beside a period that holds today", async () => {
    await seedShift("2026-12-15");
    const region = await showCard();
    expect(within(region).getByText(/this week$/)).toBeTruthy();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Next month" }));
    expect(within(region).queryByText(/this week$/)).toBeNull();
    await user.click(today(region));
    expect(within(region).getByText(/this week$/)).toBeTruthy();
  });
});

describe("the Year view", () => {
  it("shows twelve months, counts shift days, and opens a month in Month view", async () => {
    await seedShift("2026-12-15");
    const region = await showCard();
    await chooseView(region, "Year");
    const months = within(region).getAllByRole("button", { name: /^Open \w+ 2026/ });
    expect(months).toHaveLength(12);
    expect(within(region).getByRole("button", { name: "Open December 2026, today is 14 December, 1 day with shifts: 15 December" })).toBeTruthy();
    await userEvent.setup().click(within(region).getByRole("button", { name: "Open March 2026" }));
    expect(within(region).getByRole("heading", { name: "March 2026" })).toBeTruthy();
    expect(within(region).getByRole("button", { name: "View: Month" })).toBeTruthy();
    // Opening a month is not a pick from the view menu: Schedule still opens as it was chosen.
    expect(window.localStorage.getItem("docier:schedule-view")).toBe("year");
  });

  it("keeps keyboard focus in Schedule after opening a month from the keyboard", async () => {
    const region = await showCard();
    await chooseView(region, "Year");
    const user = userEvent.setup();
    within(region).getByRole("button", { name: "Open March 2026" }).focus();
    await user.keyboard("{Enter}");
    expect(within(region).getByRole("heading", { name: "March 2026" })).toBeTruthy();
    expect(region.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(within(region).getByRole("button", { name: "View: Month" }));
  });

  it("says which days have shifts and which is today, and marks them by shape as well as colour", async () => {
    await seedShift("2026-12-03");
    await seedShift("2026-12-14");
    const region = await showCard();
    await chooseView(region, "Year");
    expect(within(region).getByRole("button", { name: "Open December 2026, today is 14 December, 2 days with shifts: 3 and 14 December" })).toBeTruthy();
    const december = within(region).getByRole("button", { name: /^Open December 2026/ }).closest(".sched-mini")!;
    const days = Array.from(december.querySelectorAll(".sched-mini-days span:not(.is-blank)"));
    // Each marker carries a shape class, not only a colour: a dot for a shift, a ring for today, both when they meet.
    expect(days[2].className).toBe("is-shift is-dot");
    expect(days[13].className).toBe("is-today is-ring is-shift is-dot");
    expect(days[14].className).toBe("");
  });

  it("says which days have events, and marks them by shape as well as colour", async () => {
    await send("POST", "/api/schedule-events", { title: "Training", first: "2026-12-21", last: "2026-12-22", allDay: true });
    const region = await showCard();
    await chooseView(region, "Year");
    expect(within(region).getByRole("button", { name: "Open December 2026, today is 14 December, 2 days with events: 21 and 22 December" })).toBeTruthy();
    const december = within(region).getByRole("button", { name: /^Open December 2026/ }).closest(".sched-mini")!;
    const days = Array.from(december.querySelectorAll(".sched-mini-days span:not(.is-blank)"));
    // A band along the day's foot, so an event day isn't told apart by colour alone.
    expect(days[20].className).toBe("is-event is-band");
    expect(days[21].className).toBe("is-event is-band");
  });
});
