import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_HOME_LAYOUT, TOUR_PANELS } from "@core/home-panels";
import { closePanel, fillGroup, groupOf, setFold, toggleFold } from "@core/workspace-layout";
import { revealHomePanels, useHomeLayout, useLayoutHold, type HomeLayout } from "./home-panels-store";

const KEY = "docier:workspace:home";

function Layout() {
  const { layout, change, undo } = useHomeLayout();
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
