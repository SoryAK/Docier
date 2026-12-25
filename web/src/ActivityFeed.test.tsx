import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkMapMoment, WorkMapRole } from "@core/work-map";
import { ActivityCard } from "./ActivityCard";
import { stubBrowser, useRealApp } from "./test/app-fetch";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  server.close();
});

// Wednesday, December 16, 2026, at noon.
const NOW = new Date(2026, 11, 16, 12);
const at = (day: number, hour = 10) => new Date(2026, 11, day, hour).toISOString();
const moment = (id: string, date: string, title: string): WorkMapMoment => ({ id, date, title, detail: "", isPublic: false });

function role(over: Partial<WorkMapRole> & { notes?: WorkMapMoment[]; milestones?: WorkMapMoment[]; summary?: string }): WorkMapRole {
  const { notes = [], milestones = [], summary = "", ...rest } = over;
  return {
    id: "r1",
    kind: "job",
    title: "Technician",
    organization: "Sharp Packaging",
    locationLabel: "",
    careerGroup: "",
    startDate: "2023-01-01",
    endDate: "",
    isCurrent: true,
    description: "",
    achievements: [],
    factId: null,
    factVersion: null,
    evidenceIds: [],
    claims: [],
    locations: [],
    media: [],
    linkedEvidence: [],
    details: { notes, milestones, events: [], summary } as unknown as WorkMapRole["details"],
    ...rest,
  };
}

const ROLES = [
  role({
    summary: "Night shift team lead",
    notes: [moment("n1", "2026-12-15", "Asked about days")],
    milestones: [moment("m1", "2025-03", "Moved to night lead")],
    edits: [{ id: "e1", at: at(16, 9), area: "role", summary: "Changed the title", canUndo: true, blocked: null, changes: [{ label: "Title", was: "Tech", now: "Lead" }] }],
  }),
  role({
    id: "r2",
    organization: "Waters Corp.",
    isCurrent: false,
    startDate: "2021-01",
    endDate: "2022-06",
    edits: [{ id: "e2", at: at(12), area: "role", summary: "Changed the group", canUndo: true, blocked: null }],
  }),
];

function show(onOpen = vi.fn()) {
  render(<ActivityCard roles={ROLES} now={NOW} onOpen={onOpen} />);
  return screen.getByRole("region", { name: "Activity" });
}

/** The entries' rows, without the days' headings. */
const rows = (region: HTMLElement) =>
  within(within(region).getByLabelText("Activity entries"))
    .queryAllByRole("button")
    .filter((button) => !button.hasAttribute("aria-expanded"));

describe("Activity's toolbar", () => {
  it("opens a search row, and remembers it is open", async () => {
    let region = show();
    const user = userEvent.setup();
    expect(within(region).queryByRole("searchbox", { name: "Search activity" })).toBeNull();
    await user.click(within(region).getByRole("button", { name: "Search activity" }));
    await user.type(within(region).getByRole("searchbox", { name: "Search activity" }), "waters");
    expect(rows(region).length).toBeGreaterThan(0);
    expect(rows(region).every((row) => row.getAttribute("aria-label")!.includes("Waters Corp."))).toBe(true);
    cleanup();
    region = show();
    expect(within(region).getByRole("searchbox", { name: "Search activity" })).toBeTruthy();
  });

  it("filters by kinds with counts, says what is filtered, and clears", async () => {
    const region = show();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Filter" }));
    const changes = await screen.findByRole("menuitemcheckbox", { name: /^Changes/ });
    expect(changes.textContent).toContain("2");
    await user.click(changes);
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Notes/ }));
    await user.keyboard("{Escape}");
    expect(within(region).getByRole("button", { name: "Filter, 2 on" })).toBeTruthy();
    expect(within(region).getByText("Changes, Notes")).toBeTruthy();
    expect(rows(region).map((row) => row.getAttribute("aria-label")!.split(" · ")[0])).toEqual(["Change", "Note", "Change"]);
    await user.click(within(region).getByRole("button", { name: "Clear" }));
    expect(within(region).getByRole("button", { name: "Filter" })).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem("docier:activity")!).kinds).toEqual([]);
  });

  it("reads oldest first, and back", async () => {
    const region = show();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Newest first" }));
    expect(within(region).getAllByRole("group")[0]!.getAttribute("aria-label")).toBe("Earlier");
    await user.click(within(region).getByRole("button", { name: "Oldest first" }));
    expect(within(region).getAllByRole("group")[0]!.getAttribute("aria-label")).toBe("Now");
  });
});

describe("Activity's days", () => {
  it("starts This week and Earlier folded, and remembers a fold", async () => {
    let region = show();
    expect(within(region).getByRole("button", { name: /^This week/ }).getAttribute("aria-expanded")).toBe("false");
    expect(within(region).getByRole("button", { name: /^Earlier/ }).getAttribute("aria-expanded")).toBe("false");
    expect(within(region).queryByRole("button", { name: /Moved to night lead/ })).toBeNull();
    await userEvent.setup().click(within(region).getByRole("button", { name: /^Today/ }));
    cleanup();
    region = show();
    expect(within(region).getByRole("button", { name: /^Today/ }).getAttribute("aria-expanded")).toBe("false");
  });
});

describe("what's new since the last visit", () => {
  it("marks it, draws the line, counts it, and clears it with ✓", async () => {
    window.localStorage.setItem("docier:activity-visit", at(16, 8));
    const region = show();
    const fresh = within(region).getByRole("button", { name: /^Change · Sharp Packaging · Changed the title · 3 h, new$/ });
    expect(fresh).toBeTruthy();
    expect(within(region).getByText("Seen before this")).toBeTruthy();
    expect(within(region).getByText("· 1 new")).toBeTruthy();
    const seen = within(region).getByRole("button", { name: "Mark all as seen" }) as HTMLButtonElement;
    await userEvent.setup().click(seen);
    expect(within(region).queryByText("Seen before this")).toBeNull();
    expect(within(region).queryByRole("button", { name: /, new$/ })).toBeNull();
    expect(seen.disabled).toBe(true);
  });

  it("counts a new change that only touched a note, and lets ✓ clear it", async () => {
    window.localStorage.setItem("docier:activity-visit", at(16, 8));
    const noteEdit = { id: "e3", at: at(16, 11), area: "role", summary: "Added a note", canUndo: true, blocked: null, keys: ["notes"] };
    render(<ActivityCard roles={[role({ notes: [moment("n1", "2026-12-15", "Asked about days")], edits: [noteEdit] as WorkMapRole["edits"] })]} now={NOW} onOpen={vi.fn()} />);
    const region = screen.getByRole("region", { name: "Activity" });
    const user = userEvent.setup();
    const seen = within(region).getByRole("button", { name: "Mark all as seen" }) as HTMLButtonElement;
    expect(seen.disabled).toBe(false);
    await user.click(within(region).getByRole("button", { name: "Filter" }));
    const changes = await screen.findByRole("menuitemcheckbox", { name: /^Changes/ });
    expect(changes.textContent).toContain("1");
    await user.click(changes);
    await user.keyboard("{Escape}");
    expect(within(region).getByRole("button", { name: /Added a note.*, new$/ })).toBeTruthy();
    await user.click(seen);
    expect(within(region).queryByRole("button", { name: /, new$/ })).toBeNull();
    expect(seen.disabled).toBe(true);
  });

  it("calls nothing new on a first visit", () => {
    const region = show();
    expect(within(region).queryByRole("button", { name: /, new$/ })).toBeNull();
    expect((within(region).getByRole("button", { name: "Mark all as seen" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("the reading pane", () => {
  it("opens an entry, steps with the arrow keys, closes with Escape, and opens the job", async () => {
    const onOpen = vi.fn();
    const region = show(onOpen);
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: /^Change · Sharp Packaging · Changed the title/ }));
    const pane = within(region).getByRole("region", { name: "Entry" });
    expect(within(pane).getByRole("heading", { name: "Changed the title" })).toBeTruthy();
    expect(within(pane).getByText("Tech")).toBeTruthy();
    expect(within(pane).getByText("Lead")).toBeTruthy();
    await user.keyboard("{ArrowDown}");
    expect(within(within(region).getByRole("region", { name: "Entry" })).getByRole("heading", { name: "Asked about days" })).toBeTruthy();
    await user.click(within(region).getByRole("button", { name: "Open Sharp Packaging" }));
    expect(onOpen).toHaveBeenCalledWith("r1", { history: "n1" });
    await user.click(within(region).getByRole("button", { name: /^Note · Sharp Packaging/ }));
    await user.keyboard("{Escape}");
    expect(within(region).queryByRole("region", { name: "Entry" })).toBeNull();
  });

  it("keeps the keyboard in the pane while it covers a narrow list, and back on the row once closed", async () => {
    const region = show();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: /^Change · Sharp Packaging · Changed the title/ }));
    const list = within(region).getByLabelText("Activity entries");
    expect(list.closest("[inert]")).not.toBeNull();
    const pane = () => within(region).getByRole("region", { name: "Entry" });
    expect(pane().contains(document.activeElement)).toBe(true);
    await user.keyboard("{ArrowDown}");
    expect(within(pane()).getByRole("heading", { name: "Asked about days" })).toBeTruthy();
    expect(pane().contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    expect(list.closest("[inert]")).toBeNull();
    expect(document.activeElement).toBe(within(region).getByRole("button", { name: /^Note · Sharp Packaging · Asked about days/ }));
  });

  it("closes when a filter hides the entry it shows", async () => {
    const region = show();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: /^Note · Sharp Packaging/ }));
    await user.click(within(region).getByRole("button", { name: "Filter" }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /^Changes/ }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(within(region).queryByRole("region", { name: "Entry" })).toBeNull());
  });
});

describe("the reading pane beside a wide list", () => {
  let resize: Array<(width: number) => void>;
  beforeEach(() => {
    resize = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private callback: ResizeObserverCallback) {}
        observe() {
          resize.push((width) => this.callback([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver));
        }
        unobserve() {}
        disconnect() {}
      },
    );
    const real = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("activity-feed") ? ({ width: 800, height: 400, top: 0, left: 0, right: 800, bottom: 400 } as DOMRect) : real.call(this);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("keeps a wide list clickable when Activity starts folded and is unfolded", async () => {
    const controls = { id: "activity", filled: false, onFold: () => {}, onFill: () => {}, onClose: () => {} } as const;
    const view = render(<ActivityCard roles={ROLES} now={NOW} onOpen={vi.fn()} panel={{ ...controls, folded: true } as never} />);
    view.rerender(<ActivityCard roles={ROLES} now={NOW} onOpen={vi.fn()} panel={{ ...controls, folded: false } as never} />);
    const region = screen.getByRole("region", { name: "Activity" });
    await userEvent.setup().click(within(region).getByRole("button", { name: /^Change · Sharp Packaging · Changed the title/ }));
    expect(within(region).getByLabelText("Activity entries").closest("[inert]")).toBeNull();
  });

  it("moves the keyboard into the pane when the panel narrows and the pane covers the list", async () => {
    const region = show();
    await userEvent.setup().click(within(region).getByRole("button", { name: /^Change · Sharp Packaging · Changed the title/ }));
    expect(document.activeElement).toBe(within(region).getByRole("button", { name: /^Change · Sharp Packaging · Changed the title/ }));
    act(() => resize.forEach((to) => to(400)));
    expect(within(region).getByLabelText("Activity entries").closest("[inert]")).not.toBeNull();
    expect(within(region).getByRole("region", { name: "Entry" }).contains(document.activeElement)).toBe(true);
  });
});

describe("the scroll box", () => {
  it("grows and shrinks from its grip, and a double-click resets it", () => {
    const region = show();
    const grip = within(region).getByRole("button", { name: "Resize the list" });
    fireEvent.keyDown(grip, { key: "ArrowDown" });
    expect(JSON.parse(window.localStorage.getItem("docier:activity")!).height).toBe(360);
    fireEvent.doubleClick(grip);
    expect(within(region).getByLabelText("Activity entries").closest<HTMLElement>(".activity-box")!.style.getPropertyValue("--feed-h")).toBe("340px");
  });

  it("counts what shows", () => {
    const region = show();
    expect(within(region).getByText(/^\d+ of \d+ entries$/)).toBeTruthy();
  });
});
