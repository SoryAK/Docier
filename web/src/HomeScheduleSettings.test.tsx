import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeScheduleSettings } from "./HomeScheduleSettings";
import { TimeFormatProvider, useTimeFormat } from "./time-format";
import { send } from "./test/career-page";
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

async function stored() {
  const response = await send("GET", "/api/home-settings");
  return ((await response.json()) as { settings: { restMinimumHours: number } }).settings.restMinimumHours;
}

async function field() {
  const input = await screen.findByRole("spinbutton", { name: /Warn when rest between shifts is under/ });
  await waitFor(() => expect((input as HTMLInputElement).value).toBe("10"));
  return input;
}

describe("Settings, Home", () => {
  it("shows 10 and saves 6", async () => {
    render(<HomeScheduleSettings />);
    const input = await field();
    const user = userEvent.setup();
    await user.clear(input);
    await user.type(input, "6");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(await stored()).toBe(6);
  });

  it("holds the fields while a save is on its way, so a later edit isn't overwritten", async () => {
    render(<HomeScheduleSettings />);
    const input = await field();
    const user = userEvent.setup();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const real = globalThis.fetch;
    globalThis.fetch = ((request: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "PUT" ? held.then(() => real(request, init)) : real(request, init)) as typeof fetch;
    try {
      await user.clear(input);
      await user.type(input, "6");
      await user.click(screen.getByRole("button", { name: "Save" }));
      // Held fields are marked aria-disabled and can't be changed.
      await waitFor(() => expect(input.getAttribute("aria-disabled")).toBe("true"));
      for (const option of screen.getAllByRole("radio")) expect(option.getAttribute("aria-disabled")).toBe("true");
      release();
      expect(await screen.findByText("Saved.")).toBeTruthy();
      await waitFor(() => expect(input.getAttribute("aria-disabled")).toBeNull());
    } finally {
      globalThis.fetch = real;
    }
  });

  it("says 0 turns it off", async () => {
    render(<HomeScheduleSettings />);
    await field();
    expect(screen.getByText("0 turns the warning off.")).toBeTruthy();
    expect(screen.getAllByText("Warn when rest between shifts is under").some((el) => !el.closest("label"))).toBe(true);
    expect(screen.getByText("hours")).toBeTruthy();
  });

  it("refuses 25 and keeps the stored value", async () => {
    render(<HomeScheduleSettings />);
    const input = await field();
    const user = userEvent.setup();
    await user.clear(input);
    await user.type(input, "25");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Choose whole hours from 0 to 24.")).toBeTruthy();
    expect(screen.queryByText("Saved.")).toBeNull();
    expect(await stored()).toBe(10);
  });

  it("refuses 1.5 and -1 and keeps the stored value", async () => {
    render(<HomeScheduleSettings />);
    const input = await field();
    const user = userEvent.setup();
    for (const entry of ["1.5", "-1"]) {
      await user.clear(input);
      await user.type(input, entry);
      await user.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText("Choose whole hours from 0 to 24.")).toBeTruthy();
      expect(await stored()).toBe(10);
    }
  });

  it("refuses an empty box and keeps the stored value", async () => {
    render(<HomeScheduleSettings />);
    const input = await field();
    const user = userEvent.setup();
    await user.clear(input);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Choose whole hours from 0 to 24.")).toBeTruthy();
    expect(await stored()).toBe(10);
  });

  it("tells Home it saved", async () => {
    const onSaved = vi.fn();
    render(<HomeScheduleSettings onSaved={onSaved} />);
    const input = await field();
    const user = userEvent.setup();
    await user.clear(input);
    await user.type(input, "8");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Saved.");
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("switches times to 12-hour, and the app reads them that way at once", async () => {
    function Shown() {
      return <output aria-label="Times read">{useTimeFormat()}</output>;
    }
    render(
      <TimeFormatProvider>
        <HomeScheduleSettings />
        <Shown />
      </TimeFormatProvider>,
    );
    await field();
    const user = userEvent.setup();
    const twentyFour = screen.getByRole("radio", { name: /24-hour/ });
    expect(twentyFour.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByLabelText("Times read").textContent).toBe("24h");
    await user.click(screen.getByRole("radio", { name: /12-hour/ }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const settings = ((await (await send("GET", "/api/home-settings")).json()) as { settings: { timeFormat: string } }).settings;
    expect(settings.timeFormat).toBe("12h");
    expect(screen.getByLabelText("Times read").textContent).toBe("12h");
  });

  it("lets the time format change only once Settings has loaded, so the load can't undo a choice", async () => {
    const inner = globalThis.fetch;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET").toUpperCase() === "GET" && input === "/api/home-settings") await gate;
      return inner(input, init);
    }) as typeof fetch;
    render(<HomeScheduleSettings />);
    const twelve = screen.getByRole("radio", { name: /12-hour/ });
    expect(twelve.getAttribute("aria-disabled")).toBe("true");
    await userEvent.setup().click(twelve);
    expect(twelve.getAttribute("aria-checked")).toBe("false");
    await act(async () => release());
    await field();
    expect(screen.getByRole("radio", { name: /12-hour/ }).getAttribute("aria-disabled")).not.toBe("true");
  });
});
