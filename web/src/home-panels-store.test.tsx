import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_HOME_LAYOUT, TOUR_PANELS } from "@core/home-panels";
import { closePanel, fillGroup, groupOf, place, setFold, toggleFold } from "@core/workspace-layout";
import { newGroupId, revealHomePanels, useHomeLayout, useLayoutHold, type HomeLayout } from "./home-panels-store";

const KEY = "docier:workspace:home";

let api: ReturnType<typeof useHomeLayout>;

function Layout() {
  api = useHomeLayout();
  const { layout, change, undo } = api;
  return (
    <>
      <p data-testid="layout">{JSON.stringify(layout)}</p>
      <button type="button" onClick={() => change((current) => setFold(current, "g-timeline", true))}>
        Fold Timeline
      </button>
      <button type="button" onClick={() => undo()}>
        Undo
      </button>
    </>
  );
}

function Holder({ held }: { held: boolean }) {
  useLayoutHold(held);
  return null;
}

function Tab({ holds }: { holds: boolean[] }) {
  return (
    <>
      <Layout />
      {holds.map((held, i) => (
        <Holder key={i} held={held} />
      ))}
    </>
  );
}

function shown(): HomeLayout {
  return JSON.parse(screen.getByTestId("layout").textContent ?? "{}") as HomeLayout;
}

function kept(): HomeLayout | null {
  return JSON.parse(window.localStorage.getItem(KEY) ?? "null") as HomeLayout | null;
}

/** Another window saves a layout; this one hears of it through a storage event. */
function otherTab(layout: HomeLayout) {
  act(() => {
    window.localStorage.setItem(KEY, JSON.stringify(layout));
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
  });
}

const closedSchedule = closePanel(DEFAULT_HOME_LAYOUT, "schedule");
const isClosed = (layout: HomeLayout, panel: "schedule" | "timeline") => groupOf(layout, panel) === null;

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  act(() => revealHomePanels(null));
  cleanup();
});

describe("Home's layout across windows", () => {
  it("takes another window's change at once when nothing holds it", () => {
    render(<Tab holds={[false]} />);
    otherTab(closedSchedule);
    expect(isClosed(shown(), "schedule")).toBe(true);
  });

  it("keeps this window's layout while held, and takes the latest change when let go", () => {
    const { rerender } = render(<Tab holds={[true]} />);
    otherTab(toggleFold(DEFAULT_HOME_LAYOUT, "g-schedule"));
    otherTab(closedSchedule);
    expect(shown()).toEqual(DEFAULT_HOME_LAYOUT);
    // Still remembered for the next visit.
    expect(isClosed(kept()!, "schedule")).toBe(true);
    rerender(<Tab holds={[false]} />);
    expect(isClosed(shown(), "schedule")).toBe(true);
  });

  it("waits for the last hold to be let go", () => {
    const { rerender } = render(<Tab holds={[true, true]} />);
    otherTab(closedSchedule);
    rerender(<Tab holds={[false, true]} />);
    expect(isClosed(shown(), "schedule")).toBe(false);
    rerender(<Tab holds={[false, false]} />);
    expect(isClosed(shown(), "schedule")).toBe(true);
  });

  it("lets go when the holder goes away", () => {
    const { rerender } = render(<Tab holds={[true]} />);
    otherTab(closedSchedule);
    rerender(<Tab holds={[]} />);
    expect(isClosed(shown(), "schedule")).toBe(true);
  });

  it("applies this window's own change at once while held, and saves it with the other window's", () => {
    const { rerender } = render(<Tab holds={[true]} />);
    otherTab(closedSchedule);
    act(() => screen.getByRole("button", { name: "Fold Timeline" }).click());
    expect(groupOf(shown(), "timeline")!.folded).toBe(true);
    expect(isClosed(shown(), "schedule")).toBe(false);
    expect(kept()).toEqual(setFold(closedSchedule, "g-timeline", true));
    rerender(<Tab holds={[false]} />);
    expect(groupOf(shown(), "timeline")!.folded).toBe(true);
    expect(isClosed(shown(), "schedule")).toBe(true);
  });

  it("takes back this window's own change while held", () => {
    render(<Tab holds={[true]} />);
    act(() => screen.getByRole("button", { name: "Fold Timeline" }).click());
    act(() => screen.getByRole("button", { name: "Undo" }).click());
    expect(groupOf(shown(), "timeline")!.folded).toBe(false);
    expect(kept()).toBeNull();
  });
});

describe("Home's layout kept", () => {
  const OLD_KEY = "docier:home-panels";
  const full = () => {
    throw new DOMException("full", "QuotaExceededError");
  };

  it("keeps Reset at the defaults after an older window writes its old choices again", () => {
    window.localStorage.setItem(OLD_KEY, JSON.stringify({ closed: ["timeline"] }));
    render(<Tab holds={[]} />);
    expect(isClosed(shown(), "timeline")).toBe(true);
    window.localStorage.setItem(OLD_KEY, JSON.stringify({ closed: ["timeline"] }));
    act(() => api.change(() => DEFAULT_HOME_LAYOUT));
    expect(isClosed(shown(), "timeline")).toBe(false);
    expect(kept()).toBeNull();
  });

  it("keeps the old choices when the new layout can't be written", () => {
    window.localStorage.setItem(OLD_KEY, JSON.stringify({ closed: ["timeline"] }));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(full);
    render(<Tab holds={[]} />);
    expect(window.localStorage.getItem(OLD_KEY)).not.toBeNull();
  });

  it("gives a panel moved while held the same new place in what is shown and what is kept", () => {
    render(<Tab holds={[true]} />);
    act(() => api.change((current) => place(current, "schedule", { type: "column", index: 0 }, newGroupId)));
    expect(shown().columns[0]).toEqual(kept()!.columns[0]);
  });

  it("doesn't undo over another window's change while held", () => {
    render(<Tab holds={[true]} />);
    act(() => screen.getByRole("button", { name: "Fold Timeline" }).click());
    act(() => api.change((current) => current));
    otherTab(closedSchedule);
    act(() => screen.getByRole("button", { name: "Undo" }).click());
    expect(kept()).toEqual(closedSchedule);
  });

  it("keeps Reset at the defaults when the old choices were kept but the moved mark could not be", () => {
    window.localStorage.setItem(OLD_KEY, JSON.stringify({ closed: ["timeline"] }));
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === "docier:workspace:home:moved") full();
      setItem.call(this, key, value);
    });
    render(<Tab holds={[]} />);
    expect(isClosed(shown(), "timeline")).toBe(true);
    act(() => api.change(() => DEFAULT_HOME_LAYOUT));
    expect(isClosed(shown(), "timeline")).toBe(false);
    expect(kept()).toBeNull();
  });

  it("makes no group while held that isn't in what is kept", () => {
    render(<Tab holds={[true]} />);
    otherTab(place(DEFAULT_HOME_LAYOUT, "schedule", { type: "column", index: 0 }, () => "g-left"));
    act(() => api.change((current) => place(current, "schedule", { type: "column", index: 0 }, newGroupId)));
    const ids = (layout: HomeLayout) => JSON.stringify(layout).match(/"id":"[^"]+"/g) ?? [];
    // What this window held before keeps its own groups; anything else must be a group that is kept.
    const known = [...ids(kept()!), ...ids(DEFAULT_HOME_LAYOUT)];
    expect(ids(shown()).filter((id) => !known.includes(id))).toEqual([]);
  });

  it("doesn't undo twice over another window's change", () => {
    render(<Tab holds={[]} />);
    act(() => screen.getByRole("button", { name: "Fold Timeline" }).click());
    otherTab(closedSchedule);
    act(() => api.change((current) => setFold(current, "g-activity", true)));
    act(() => screen.getByRole("button", { name: "Undo" }).click());
    expect(isClosed(shown(), "schedule")).toBe(true);
    act(() => screen.getByRole("button", { name: "Undo" }).click());
    expect(isClosed(shown(), "schedule")).toBe(true);
    expect(isClosed(kept()!, "schedule")).toBe(true);
  });

  it("undoes twice after two changes storage couldn't keep, once it can again", () => {
    render(<Tab holds={[]} />);
    const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(full);
    act(() => screen.getByRole("button", { name: "Fold Timeline" }).click());
    act(() => api.change((current) => closePanel(current, "schedule")));
    blocked.mockRestore();
    act(() => screen.getByRole("button", { name: "Undo" }).click());
    expect(isClosed(shown(), "schedule")).toBe(false);
    act(() => screen.getByRole("button", { name: "Undo" }).click());
    expect(groupOf(shown(), "timeline")!.folded).toBe(false);
    expect(kept()).toBeNull();
  });
});

describe("panels shown for the tour", () => {
  it("shows the tour's panels over the kept layout without changing what is kept", () => {
    const hidden = fillGroup(toggleFold(closePanel(DEFAULT_HOME_LAYOUT, "timeline"), "g-schedule"), "g-activity");
    window.localStorage.setItem(KEY, JSON.stringify(hidden));
    render(<Tab holds={[]} />);
    act(() => revealHomePanels(TOUR_PANELS));
    expect(isClosed(shown(), "timeline")).toBe(false);
    expect(groupOf(shown(), "schedule")!.folded).toBe(false);
    expect(shown().filled).toBeNull();
    expect(kept()).toEqual(hidden);
    act(() => revealHomePanels(null));
    expect(shown()).toEqual(hidden);
  });
});

describe("Undo across holds", () => {
  it("puts back what a hold showed only within that hold, so a later hold keeps what is kept", () => {
    const { rerender } = render(<Tab holds={[true]} />);
    otherTab(closedSchedule);
    act(() => api.change((current) => setFold(current, "g-timeline", true), "Resized", "gap:k"));
    rerender(<Tab holds={[false]} />);
    act(() => api.change((current) => setFold(current, "g-steps", true), "Resized", "gap:k"));
    rerender(<Tab holds={[true]} />);
    act(() => screen.getByRole("button", { name: "Undo" }).click());
    expect(isClosed(shown(), "schedule")).toBe(true);
  });
});
