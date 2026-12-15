import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeScheduleSettings } from "./HomeScheduleSettings";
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
});
