import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_HOME_LAYOUT } from "@core/home-panels";
import { useSavedLayouts } from "./home-layouts-store";

const KEY = "docier:workspace:home:saved";
let api: ReturnType<typeof useSavedLayouts>;
function Saved() {
  api = useSavedLayouts();
  return null;
}
const names = () => (JSON.parse(window.localStorage.getItem(KEY) ?? "[]") as Array<{ name: string }>).map((item) => item.name);

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "locks");
});

describe("Home's saved layouts kept", () => {
  it("says when storage couldn't keep a save, and keeps it here through the next edit", async () => {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === KEY) throw new DOMException("full", "QuotaExceededError");
      setItem.call(this, key, value);
    });
    render(<Saved />);
    const saved = await act(() => api.save("Planning", DEFAULT_HOME_LAYOUT));
    expect(saved).toMatchObject({ ok: true, stored: false });
    const id = api.list[0]!.id;
    const renamed = await act(() => api.rename(id, "Week"));
    expect(renamed).toMatchObject({ ok: true, stored: false });
    expect(api.list.map((item) => item.name)).toEqual(["Week"]);
  });

  it("waits its turn with Home's other windows, so a save made meanwhile in another isn't lost", async () => {
    let release: () => void = () => {};
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: {
        request: (_name: string, work: () => unknown) =>
          new Promise((done) => {
            release = () => done(work());
          }),
      },
    });
    render(<Saved />);
    let pending!: Promise<unknown>;
    act(() => {
      pending = Promise.resolve(api.save("Planning", DEFAULT_HOME_LAYOUT));
    });
    // Another window, holding the lock first, keeps its own save.
    window.localStorage.setItem(KEY, JSON.stringify([{ id: "other", name: "Other", layout: DEFAULT_HOME_LAYOUT }]));
    await act(async () => {
      release();
      await pending;
    });
    expect(names()).toEqual(["Other", "Planning"]);
  });
});
