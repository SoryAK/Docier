import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closePanel, setFold, type HomePanelsState } from "@core/home-panels";
import { useHomePanels, useLayoutHold } from "./home-panels-store";

const KEY = "docier:home-panels";

function Layout() {
  const [state, change] = useHomePanels();
  return (
    <>
      <p data-testid="layout">{JSON.stringify(state)}</p>
      <button type="button" onClick={() => change((s) => setFold(s, "timeline", true))}>
        Fold Timeline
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

function shown(): HomePanelsState {
  return JSON.parse(screen.getByTestId("layout").textContent ?? "{}") as HomePanelsState;
}

function kept(): HomePanelsState {
  return JSON.parse(window.localStorage.getItem(KEY) ?? "null") as HomePanelsState;
}

/** Another window saves a layout; this one hears of it through a storage event. */
function otherTab(state: HomePanelsState) {
  act(() => {
    window.localStorage.setItem(KEY, JSON.stringify(state));
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
  });
}

const closedSchedule: HomePanelsState = { folded: [], closed: ["schedule"], filled: null };

beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

describe("Home's panel layout across windows", () => {
  it("takes another window's change at once when nothing holds it", () => {
    render(<Tab holds={[false]} />);
    otherTab(closedSchedule);
    expect(shown().closed).toEqual(["schedule"]);
  });

  it("keeps this window's layout while held, and takes the latest change when let go", () => {
    const { rerender } = render(<Tab holds={[true]} />);
    otherTab({ folded: ["schedule"], closed: [], filled: null });
    otherTab(closedSchedule);
    expect(shown()).toEqual({ folded: [], closed: [], filled: null });
    // Still remembered for the next visit.
    expect(kept().closed).toEqual(["schedule"]);
    rerender(<Tab holds={[false]} />);
    expect(shown()).toEqual(closedSchedule);
  });

  it("waits for the last hold to be let go", () => {
    const { rerender } = render(<Tab holds={[true, true]} />);
    otherTab(closedSchedule);
    rerender(<Tab holds={[false, true]} />);
    expect(shown().closed).toEqual([]);
    rerender(<Tab holds={[false, false]} />);
    expect(shown().closed).toEqual(["schedule"]);
  });

  it("lets go when the holder goes away", () => {
    const { rerender } = render(<Tab holds={[true]} />);
    otherTab(closedSchedule);
    rerender(<Tab holds={[]} />);
    expect(shown().closed).toEqual(["schedule"]);
  });

  it("applies this window's own change at once while held, and saves it with the other window's", () => {
    const { rerender } = render(<Tab holds={[true]} />);
    otherTab(closedSchedule);
    act(() => screen.getByRole("button", { name: "Fold Timeline" }).click());
    expect(shown()).toEqual({ folded: ["timeline"], closed: [], filled: null });
    expect(kept()).toEqual(setFold(closePanel({ folded: [], closed: [], filled: null }, "schedule"), "timeline", true));
    rerender(<Tab holds={[false]} />);
    expect(shown()).toEqual({ folded: ["timeline"], closed: ["schedule"], filled: null });
  });
});
