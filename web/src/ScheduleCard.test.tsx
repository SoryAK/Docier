import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { ScheduleCard } from "./ScheduleCard";
import type { PanelControls } from "./HomePanel";
import { send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { addKind, scheduleFirstLoaded } from "./test/schedule-view";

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

async function seedPlan() {
  await send("POST", "/api/plans", {
    title: "Job search plan",
    horizon: "90 days",
    tasks: [
      { title: "Follow up with Jefferson", dueOn: "2026-12-14" },
      { title: "Send thank-you notes", dueOn: "2026-12-18" },
      { title: "Update references", dueOn: "2026-12-10" },
    ],
  });
}

function card(canAdd = false) {
  return <ScheduleCard today={TODAY} canAddApplicationItems={canAdd} onOpenOpportunities={() => {}} />;
}

async function showCard() {
  render(card());
  await screen.findByRole("button", { name: "Monday, December 14, 1 item" });
  return screen.getByRole("region", { name: "Schedule" });
}

describe("ScheduleCard", () => {
  it("shows the month and marks today", async () => {
    await seedPlan();
    const region = await showCard();
    expect(within(region).getByRole("heading", { name: "Schedule" })).toBeTruthy();
    expect(within(region).getByText("December 2026")).toBeTruthy();
    const today = within(region).getByRole("button", { name: "Monday, December 14, 1 item" });
    expect(today.getAttribute("aria-current")).toBe("date");
  });

  it("lists overdue first, then what's coming", async () => {
    await seedPlan();
    const region = await showCard();
    const texts = ["Overdue", "Update references", "Today · Mon 14", "Follow up with Jefferson", "Fri 18", "Send thank-you notes"];
    const nodes = texts.map((text) => within(region).getByText(text));
    for (let i = 1; i < nodes.length; i++) {
      expect(nodes[i - 1]!.compareDocumentPosition(nodes[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("shows a picked day", async () => {
    await seedPlan();
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Friday, December 18, 1 item" }));
    expect(within(region).getByRole("heading", { name: "Friday, December 18" })).toBeTruthy();
    expect(within(region).getByText("Send thank-you notes")).toBeTruthy();
    expect(within(region).queryByText("Follow up with Jefferson")).toBeNull();
    await user.click(within(region).getByRole("button", { name: "Coming up" }));
    expect(within(region).getByText("Overdue")).toBeTruthy();
  });

  it("moves across the year", async () => {
    await seedPlan();
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Next month" }));
    expect(within(region).getByText("January 2027")).toBeTruthy();
    const first = within(region).getAllByRole("gridcell")[0]!;
    expect((first.querySelector("button") ?? first).getAttribute("aria-label")).toMatch(/^Sunday, December 27/);
    await user.click(within(region).getByRole("button", { name: "Previous month" }));
    await user.click(within(region).getByRole("button", { name: "Previous month" }));
    expect(within(region).getByText("November 2026")).toBeTruthy();
  });

  it("lists everything ahead in a box of its own height", async () => {
    await send("POST", "/api/plans", {
      title: "Busy plan",
      horizon: "90 days",
      tasks: [15, 16, 17, 18, 21, 22].map((d) => ({ title: `Task on ${d}`, dueOn: `2026-12-${d}` })),
    });
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    await waitFor(() => expect(within(region).getByText("Task on 15")).toBeTruthy());
    expect(within(region).queryAllByRole("button", { name: /^Task on/ }).length).toBe(6);
    expect(within(region).queryByRole("button", { name: /^Show all/ })).toBeNull();
    expect(within(region).getByText("Task on 22").closest(".sched-list-box")).toBeTruthy();
  });

  it("says nothing when nothing is scheduled: the calendar is enough", async () => {
    render(card(true));
    await scheduleFirstLoaded();
    expect(screen.queryByText(/^Nothing scheduled/)).toBeNull();
    expect(screen.queryByText(/Coming up/)).toBeNull();
  });

  it("says nothing when nothing is coming up", async () => {
    // A shift already worked: something is scheduled, nothing is ahead.
    const added = await send("POST", "/api/work-map/roles", { kind: "job", title: "Nurse", organization: "Penn Medicine", startDate: "2022-03-01", isCurrent: true });
    const role = ((await added.json()) as { role: { id: string } }).role.id;
    await send("POST", `/api/roles/${role}/shifts`, { day: "2026-12-01", start: "07:00", end: "19:00", name: "Day", note: "" });
    render(card(false));
    await screen.findByRole("button", { name: /^Tuesday, December 1, 1 item/ });
    await scheduleFirstLoaded();
    expect(screen.queryByText("Nothing coming up.")).toBeNull();
  });

  it("one failed load fails the card", async () => {
    server.failWhen((_m, p) => p.startsWith("/api/shifts"));
    render(card());
    await screen.findByText("Could not load your schedule.");
  });

  it("still loads when Home's settings fail, only without rest warnings", async () => {
    const added = await send("POST", "/api/work-map/roles", { kind: "job", title: "Nurse", organization: "Penn Medicine", startDate: "2022-03-01", isCurrent: true });
    const role = ((await added.json()) as { role: { id: string } }).role.id;
    await send("POST", `/api/roles/${role}/shifts`, { day: "2026-12-01", start: "07:00", end: "19:00", name: "Day", note: "" });
    server.failWhen((_m, p) => p.startsWith("/api/home-settings"));
    render(card(true));
    expect(await screen.findByRole("button", { name: /^Tuesday, December 1, 1 item/ })).toBeTruthy();
    expect(screen.queryByText("Could not load your schedule.")).toBeNull();
    expect((screen.getByRole("button", { name: "Add to schedule" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("waits to offer Add until the schedule has loaded, so a later refresh can load it", async () => {
    server.failWhen((_m, p) => p.startsWith("/api/shifts"));
    const view = render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} refreshKey={0} />);
    await screen.findByText("Could not load your schedule.");
    expect((screen.getByRole("button", { name: "Add to schedule" }) as HTMLButtonElement).disabled).toBe(true);
    server.failWhen(null);
    view.rerender(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} refreshKey={1} />);
    await scheduleFirstLoaded();
    expect((screen.getByRole("button", { name: "Add to schedule" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("holds a reload that lands while a form is open until the form closes", async () => {
    const view = render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} refreshKey={0} />);
    await scheduleFirstLoaded();
    const plan = (await (await send("POST", "/api/plans", { title: "Search", outcome: "", horizon: "90 days" })).json()) as { plan: { id: string } };
    await send("POST", `/api/plans/${plan.plan.id}/tasks`, { title: "Call the recruiter", dueOn: "2026-12-20" });
    // The reload starts with no form open; its answer comes back after one opens.
    const realFetch = globalThis.fetch;
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    let holding = true;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await realFetch(input, init);
      if (holding && String(input) === "/api/career-management") {
        holding = false;
        await held;
      }
      return response;
    }) as typeof fetch;
    try {
      view.rerender(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} refreshKey={1} />);
      await new Promise((resolve) => setTimeout(resolve, 50));
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Add to schedule" }));
      const dialog = await screen.findByRole("dialog", { name: "New event" });
      release();
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(screen.queryByText("Call the recruiter")).toBeNull();
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await screen.findByText("Call the recruiter");
    } finally {
      globalThis.fetch = realFetch;
    }
  }, 15_000);
});

describe("ScheduleCard shifts", () => {
  async function seedShift() {
    const added = await send("POST", "/api/work-map/roles", {
      kind: "job",
      title: "Nurse",
      organization: "Penn Medicine",
      startDate: "2022-03-01",
      isCurrent: true,
    });
    const role = ((await added.json()) as { role: { id: string } }).role.id;
    await send("PUT", `/api/work-map/roles/${role}/work-setup`, { shifts: [{ name: "Night", start: "19:00", end: "07:00" }] });
    await send("POST", `/api/roles/${role}/shifts`, { day: "2026-12-15", start: "19:00", end: "07:00", name: "Night", note: "" });
  }

  it("shows a shift with its times", async () => {
    await seedShift();
    render(card());
    await screen.findByRole("button", { name: "Tuesday, December 15, 1 item" });
    const region = screen.getByRole("region", { name: "Schedule" });
    const row = within(region).getByRole("button", { name: /19:00–07:00$/ });
    expect(row.textContent).toContain("19:00–07:00");
    expect(within(row).getByText("Night")).toBeTruthy();
    expect(within(row).getByText("Penn Medicine")).toBeTruthy();
  });

  it("marks shifts in gold", async () => {
    await seedShift();
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    const row = await within(region).findByRole("button", { name: /19:00–07:00$/ });
    expect(row.querySelector(".sched-mark")!.classList.contains("is-shift")).toBe(true);
  });
});

describe("ScheduleCard day grid tab stop", () => {
  const dayButton = (region: HTMLElement, name: string) => within(region).getByRole("button", { name: new RegExp(`^${name}`) });

  it("follows focus when arrow keys move it", async () => {
    await seedPlan();
    const region = await showCard();
    const user = userEvent.setup();
    const today = dayButton(region, "Monday, December 14");
    expect(today.getAttribute("tabindex")).toBe("0");
    today.focus();
    await user.keyboard("{ArrowRight}");
    const next = dayButton(region, "Tuesday, December 15");
    await waitFor(() => expect(document.activeElement).toBe(next));
    expect(next.getAttribute("tabindex")).toBe("0");
    expect(dayButton(region, "Monday, December 14").getAttribute("tabindex")).toBe("-1");
  });

  it("moves to the picked day, and resets when the month changes", async () => {
    await seedPlan();
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(dayButton(region, "Friday, December 18"));
    expect(dayButton(region, "Friday, December 18").getAttribute("tabindex")).toBe("0");
    expect(dayButton(region, "Monday, December 14").getAttribute("tabindex")).toBe("-1");
    await user.click(within(region).getByRole("button", { name: "Next month" }));
    const days = within(region).getAllByRole("button", { name: /, 2027|, January \d+/ });
    const stops = days.filter((b) => b.getAttribute("tabindex") === "0");
    expect(stops.length).toBe(1);
    expect(stops[0]!.getAttribute("aria-label")).toMatch(/^Friday, January 1/);
  });
});

describe("ScheduleCard Coming up fold", () => {
  beforeEach(() => window.localStorage.removeItem("docier:schedule-coming-up-folded"));
  afterEach(() => window.localStorage.removeItem("docier:schedule-coming-up-folded"));

  it("folds the list, says how much is in it, and opens again", async () => {
    await seedPlan();
    const region = await showCard();
    const user = userEvent.setup();
    const toggle = within(region).getByRole("button", { name: "Coming up" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    await user.click(toggle);
    const folded = within(region).getByRole("button", { name: "Coming up · 3 · 1 overdue" });
    expect(folded.getAttribute("aria-expanded")).toBe("false");
    expect(within(region).queryByText("Overdue")).toBeNull();
    expect(within(region).queryByText("Follow up with Jefferson")).toBeNull();
    await user.click(folded);
    expect(within(region).getByText("Follow up with Jefferson")).toBeTruthy();
  });

  it("stays folded the next time Home opens", async () => {
    await seedPlan();
    const region = await showCard();
    await userEvent.setup().click(within(region).getByRole("button", { name: "Coming up" }));
    cleanup();
    const again = await showCard();
    expect(within(again).getByRole("button", { name: "Coming up · 3 · 1 overdue" }).getAttribute("aria-expanded")).toBe("false");
    expect(within(again).queryByText("Follow up with Jefferson")).toBeNull();
  });

  it("still shows a picked day while folded", async () => {
    await seedPlan();
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Coming up" }));
    await user.click(within(region).getByRole("button", { name: "Friday, December 18, 1 item" }));
    expect(within(region).getByText("Send thank-you notes")).toBeTruthy();
    await user.click(within(region).getByRole("button", { name: "Coming up" }));
    expect(within(region).getByRole("button", { name: "Coming up · 3 · 1 overdue" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("has nothing to fold when nothing is scheduled", async () => {
    render(card(false));
    await scheduleFirstLoaded();
    expect(screen.queryByRole("button", { name: /^Coming up/ })).toBeNull();
  });
});

function panelControls(over: Partial<PanelControls> = {}): PanelControls {
  return { id: "schedule", folded: false, filled: false, onFold: vi.fn(), onFill: vi.fn(), onClose: vi.fn(), ...over };
}

/** Schedule on Home, folding as its button asks. */
function Foldable({ folded: startFolded = false, onBusyChange }: { folded?: boolean; onBusyChange?: (busy: boolean) => void }) {
  const [folded, setFolded] = useState(startFolded);
  return (
    <ScheduleCard
      today={TODAY}
      canAddApplicationItems={false}
      onOpenOpportunities={() => {}}
      panel={panelControls({ folded, onFold: () => setFolded((was) => !was) })}
      onBusyChange={onBusyChange}
    />
  );
}

describe("ScheduleCard on Home", () => {
  it("keeps Schedule filled when Escape only closes the Add form", async () => {
    const panel = panelControls({ filled: true });
    render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} panel={panel} />);
    await scheduleFirstLoaded();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add to schedule" }));
    await screen.findByRole("dialog", { name: "New event" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(panel.onFill).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(panel.onFill).toHaveBeenCalledTimes(1);
  });
  it("unfolds Schedule to show the form chosen from Add", async () => {
    render(<Foldable folded />);
    const add = await screen.findByRole("button", { name: "Add to schedule" });
    await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false));
    const user = userEvent.setup();
    await addKind(user, screen.getByRole("region", { name: "Schedule" }), "Task");
    expect(await screen.findByText("New task")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Fold Schedule" })).toBeTruthy();
  });
  it("a save that lands after its form went away doesn't close the form opened since", async () => {
    const realFetch = globalThis.fetch;
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    let landed!: () => void;
    const answered = new Promise<void>((done) => (landed = done));
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await realFetch(input, init);
      if (init?.method === "POST" && /\/api\/plans\/[^/]+\/tasks$/.test(String(input))) {
        await held;
        if (response.ok) setTimeout(landed, 0);
      }
      return response;
    }) as typeof fetch;
    try {
      render(<Foldable />);
      const add = await screen.findByRole("button", { name: "Add to schedule" });
      await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false));
      const user = userEvent.setup();
      await addKind(user, screen.getByRole("region", { name: "Schedule" }), "Task");
      const dialog = await screen.findByRole("dialog");
      await user.type(within(dialog).getByLabelText(/^Title/), "Call the recruiter");
      await user.type(within(dialog).getByLabelText(/^Plan title/), "Search");
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      // While the save is under way, Schedule folds and a shift form opens.
      fireEvent.click(screen.getByRole("button", { name: "Fold Schedule" }));
      await waitFor(() => expect(screen.queryByText("New task")).toBeNull());
      fireEvent.click(screen.getByRole("button", { name: "Add to schedule" }));
      fireEvent.click(await screen.findByRole("tab", { name: "Shift" }));
      expect(await screen.findByRole("dialog", { name: /New shift/ })).toBeTruthy();
      release();
      await answered;
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(screen.getByRole("dialog", { name: /New shift/ })).toBeTruthy();
    } finally {
      globalThis.fetch = realFetch;
    }
  }, 20_000);
  it("keeps the Add form on its kind while its save is under way", async () => {
    const realFetch = globalThis.fetch;
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await realFetch(input, init);
      if (init?.method === "POST" && /\/api\/schedule-events$/.test(String(input))) await held;
      return response;
    }) as typeof fetch;
    try {
      await seedPlan();
      const region = await showCard();
      const user = userEvent.setup();
      await addKind(user, region, "Event");
      const dialog = screen.getByRole("dialog", { name: "New event" });
      await user.type(within(dialog).getByLabelText(/^Title/), "Training");
      fireEvent.change(within(dialog).getByLabelText("From"), { target: { value: "2026-12-21" } });
      fireEvent.change(within(dialog).getByLabelText("To"), { target: { value: "2026-12-22" } });
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      const task = screen.getByRole("tab", { name: "Task" }) as HTMLButtonElement;
      await waitFor(() => expect(task.disabled).toBe(true));
      fireEvent.click(task);
      expect(screen.getByRole("dialog", { name: "New event" })).toBeTruthy();
      release();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    } finally {
      globalThis.fetch = realFetch;
    }
  }, 20_000);

  it("says it is busy once an event's job is picked, without any typing", async () => {
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Nurse", organization: "Penn Medicine", startDate: "2022-03-01", isCurrent: true });
    const onBusyChange = vi.fn();
    const busy = () => onBusyChange.mock.calls.at(-1)?.[0];
    render(<Foldable onBusyChange={onBusyChange} />);
    await scheduleFirstLoaded();
    const user = userEvent.setup();
    await addKind(user, screen.getByRole("region", { name: "Schedule" }), "Event");
    const dialog = await screen.findByRole("dialog", { name: "New event" });
    expect(busy()).toBe(false);
    await user.click(within(dialog).getByRole("combobox", { name: "Job" }));
    await user.click(await screen.findByRole("option", { name: /^Nurse/ }));
    await waitFor(() => expect(busy()).toBe(true));
  }, 20_000);
  it("says it is busy while a removal from an item's card is under way", async () => {
    await send("POST", "/api/schedule-events", { title: "Training", first: "2026-12-15", last: "2026-12-15", allDay: true });
    const onBusyChange = vi.fn();
    const busy = () => onBusyChange.mock.calls.at(-1)?.[0];
    const realFetch = globalThis.fetch;
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await realFetch(input, init);
      if (init?.method === "DELETE") await held;
      return response;
    }) as typeof fetch;
    try {
      render(<Foldable onBusyChange={onBusyChange} />);
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: /^Training, / }));
      await user.click(await screen.findByRole("button", { name: "Delete" }));
      await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
      await waitFor(() => expect(busy()).toBe(true));
      release();
      await waitFor(() => expect(busy()).toBe(false));
    } finally {
      globalThis.fetch = realFetch;
    }
  }, 20_000);
  it("a removal that lands after its card was closed leaves the card opened since", async () => {
    await send("POST", "/api/schedule-events", { title: "Training", first: "2026-12-15", last: "2026-12-15", allDay: true });
    await send("POST", "/api/schedule-events", { title: "Visit", first: "2026-12-16", last: "2026-12-16", allDay: true });
    const realFetch = globalThis.fetch;
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    let removed!: () => void;
    const answered = new Promise<void>((done) => (removed = done));
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await realFetch(input, init);
      if (init?.method === "DELETE") {
        await held;
        setTimeout(removed, 0);
      }
      return response;
    }) as typeof fetch;
    try {
      render(<Foldable />);
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: /^Training, / }));
      await user.click(await screen.findByRole("button", { name: "Delete" }));
      await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Training" })).toBeNull());
      await user.click(await screen.findByRole("button", { name: /^Visit, / }));
      expect(await screen.findByRole("dialog", { name: "Visit" })).toBeTruthy();
      release();
      await answered;
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(screen.getByRole("dialog", { name: "Visit" })).toBeTruthy();
    } finally {
      globalThis.fetch = realFetch;
    }
  }, 20_000);
  it("says it is busy once a named shift is picked, without any typing", async () => {
    const added = await send("POST", "/api/work-map/roles", { kind: "job", title: "Nurse", organization: "Penn Medicine", startDate: "2022-03-01", isCurrent: true });
    const role = ((await added.json()) as { role: { id: string } }).role.id;
    await send("PUT", `/api/work-map/roles/${role}/work-setup`, { shifts: [{ name: "Night", start: "19:00", end: "07:00" }] });
    const onBusyChange = vi.fn();
    const busy = () => onBusyChange.mock.calls.at(-1)?.[0];
    render(<Foldable onBusyChange={onBusyChange} />);
    const add = await screen.findByRole("button", { name: "Add to schedule" });
    await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false));
    const user = userEvent.setup();
    await addKind(user, screen.getByRole("region", { name: "Schedule" }), "Shift");
    const dialog = await screen.findByRole("dialog");
    expect(busy()).toBe(false);
    await user.click(within(dialog).getByRole("combobox", { name: "Shift" }));
    await user.click(await screen.findByRole("option", { name: "Night · 19:00–07:00" }));
    await waitFor(() => expect(busy()).toBe(true));
  }, 20_000);
  it("says it is busy while a form has input or a save is under way", async () => {
    const onBusyChange = vi.fn();
    const busy = () => onBusyChange.mock.calls.at(-1)?.[0];
    const realFetch = globalThis.fetch;
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await realFetch(input, init);
      if (init?.method === "POST" && /\/api\/plans\/[^/]+\/tasks$/.test(String(input))) await held;
      return response;
    }) as typeof fetch;
    try {
      render(<Foldable onBusyChange={onBusyChange} />);
      const add = await screen.findByRole("button", { name: "Add to schedule" });
      await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false));
      const user = userEvent.setup();
      // An empty form isn't busy; typing makes it so, and Cancel ends it.
      await addKind(user, screen.getByRole("region", { name: "Schedule" }), "Task");
      let dialog = await screen.findByRole("dialog");
      expect(busy()).toBe(false);
      await user.type(within(dialog).getByLabelText(/^Title/), "Call");
      expect(busy()).toBe(true);
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(busy()).toBe(false));
      // A save stays busy until it lands, even after Schedule folds away its form.
      await addKind(user, screen.getByRole("region", { name: "Schedule" }), "Task");
      dialog = await screen.findByRole("dialog");
      await user.type(within(dialog).getByLabelText(/^Title/), "Call the recruiter");
      await user.type(within(dialog).getByLabelText(/^Plan title/), "Search");
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      fireEvent.click(screen.getByRole("button", { name: "Fold Schedule" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(busy()).toBe(true);
      release();
      await waitFor(() => expect(busy()).toBe(false));
    } finally {
      globalThis.fetch = realFetch;
    }
  }, 20_000);
});
