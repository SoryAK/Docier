import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TimeFormatProvider, useSetTimeFormat, useTimeFormat } from "./time-format";
import { stubBrowser, useRealApp } from "./test/app-fetch";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
});
afterEach(() => {
  cleanup();
  server.close();
});

/** Holds every GET of `path` until the returned function is called. */
function holdGets(path: string): () => void {
  const inner = globalThis.fetch;
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if ((init?.method ?? "GET").toUpperCase() === "GET" && input === path) await gate;
    return inner(input, init);
  }) as typeof fetch;
  return release;
}

describe("Time format", () => {
  it("keeps a format chosen while the first load was still on its way", async () => {
    const release = holdGets("/api/home-settings");
    function Chooser() {
      const setFormat = useSetTimeFormat();
      return (
        <>
          <button type="button" onClick={() => setFormat("12h")}>
            Use 12-hour
          </button>
          <output aria-label="Times read">{useTimeFormat()}</output>
        </>
      );
    }
    render(
      <TimeFormatProvider>
        <Chooser />
      </TimeFormatProvider>,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "Use 12-hour" }));
    expect(screen.getByLabelText("Times read").textContent).toBe("12h");
    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    await waitFor(() => expect(server.requests.some((r) => r.path === "/api/home-settings")).toBe(true));
    expect(screen.getByLabelText("Times read").textContent).toBe("12h");
  });
});
