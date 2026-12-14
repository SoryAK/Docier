import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { markRestored, takeRestoredNotice } from "./restored-notice";
import { stubBrowser, useRealApp } from "./test/app-fetch";

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    minimize: async () => {},
    toggleMaximize: async () => {},
    close: async () => {},
    startDragging: async () => {},
    isMaximized: async () => false,
    onResized: async () => () => {},
  }),
}));

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
});
afterEach(() => {
  cleanup();
  server.close();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

// The desktop window has no title bar of its own, so even the screens before
// Home or first run need a way to move, shrink and close it.
describe("Docier's first screens in the desktop window", () => {
  it("can be closed while Docier is still checking", () => {
    render(<App />);
    expect(screen.getByText("Checking…")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Minimize" })).toBeTruthy();
  });

  it("can be closed when Docier can't reach its server", async () => {
    server.failWhen((_method, path) => path === "/api/me");
    render(<App />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
  });
});

describe("After a restore", () => {
  it("says the backup is back even when Docier lands in first run", async () => {
    // A backup made before first run was finished brings first run back with it.
    markRestored();
    render(<App />);
    expect(await screen.findByText("Your backup is back, with your career, profile and files.")).toBeTruthy();
    expect(takeRestoredNotice()).toBe(false);
  });
});
