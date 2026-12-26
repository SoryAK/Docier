import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ACTIVITY_CHOICES } from "@core/activity-choices";

const VISIT_KEY = "docier:activity-visit";

/** A fresh copy of the module, so its in-memory state starts empty for each test. */
async function load() {
  vi.resetModules();
  return import("./activity-choices");
}

/** Replace one of window's storages for the test; put back afterwards. */
const replaced: Array<() => void> = [];
function replaceStorage(name: "localStorage" | "sessionStorage", descriptor: PropertyDescriptor) {
  const own = Object.getOwnPropertyDescriptor(window, name);
  Object.defineProperty(window, name, { configurable: true, ...descriptor });
  replaced.push(() => {
    if (own) Object.defineProperty(window, name, own);
    else delete (window as unknown as Record<string, unknown>)[name];
  });
}

/** A storage that reads fine but refuses every write. */
function refusingStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: () => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    },
  };
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  while (replaced.length) replaced.pop()!();
});

describe("Activity when the browser blocks storage outright", () => {
  it("still shows, with the default choices, and changes still hold while the page is open", async () => {
    const blocked = {
      get() {
        throw new DOMException("Access is denied for this document.", "SecurityError");
      },
    };
    replaceStorage("localStorage", blocked);
    replaceStorage("sessionStorage", blocked);
    const { useActivityChoices, useLastVisit } = await load();

    const choices = renderHook(() => useActivityChoices());
    expect(choices.result.current[0]).toEqual(DEFAULT_ACTIVITY_CHOICES);
    act(() => choices.result.current[1]({ order: "oldest" }));
    expect(choices.result.current[0].order).toBe("oldest");

    const visit = renderHook(() => useLastVisit(new Date("2026-12-20T10:00:00Z")));
    expect(visit.result.current[0]).toBeNull();
    act(() => visit.result.current[1]());
    expect(visit.result.current[0]).not.toBeNull();
  });
});

describe("the last visit when session storage refuses writes", () => {
  it("stays the same across pages until everything is marked seen", async () => {
    window.localStorage.setItem(VISIT_KEY, "2026-12-01T09:00:00.000Z");
    replaceStorage("sessionStorage", { value: refusingStorage() });
    const { useLastVisit } = await load();
    const now = new Date("2026-12-20T10:00:00Z");

    const home = renderHook(() => useLastVisit(now));
    expect(home.result.current[0]).toBe("2026-12-01T09:00:00.000Z");
    home.unmount();

    const history = renderHook(() => useLastVisit(now));
    expect(history.result.current[0]).toBe("2026-12-01T09:00:00.000Z");
    act(() => history.result.current[1]());
    const seen = history.result.current[0];
    expect(seen).not.toBe("2026-12-01T09:00:00.000Z");
    history.unmount();

    const back = renderHook(() => useLastVisit(now));
    expect(back.result.current[0]).toBe(seen);
  });
});
