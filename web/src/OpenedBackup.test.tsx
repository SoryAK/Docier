import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CareerFile } from "@core/career-file";
import { Home } from "./Home";
import { Onboarding } from "./Onboarding";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

// What Windows handed Docier: a .docier file double-clicked in File Explorer.
const shell = vi.hoisted(() => ({
  opened: null as { name: string; bytes: Uint8Array } | null,
  listeners: [] as Array<() => void>,
  taken: 0,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (command: string) => {
    if (command === "opened_backup_name") return shell.opened?.name ?? null;
    if (command === "take_opened_backup") {
      const bytes = shell.opened?.bytes ?? new Uint8Array();
      shell.opened = null;
      shell.taken += 1;
      return bytes.buffer;
    }
    throw new Error(`unexpected ${command}`);
  },
}));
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
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (_event: string, run: () => void) => {
    shell.listeners.push(run);
    return () => {
      shell.listeners = shell.listeners.filter((listener) => listener !== run);
    };
  },
}));

let server: ReturnType<typeof useRealApp>;
let canvas: ReturnType<typeof fakeCanvas>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
  canvas = fakeCanvas();
  shell.opened = null;
  shell.listeners = [];
  shell.taken = 0;
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
});
afterEach(() => {
  cleanup();
  canvas.restore();
  server.close();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  window.location.hash = "";
});

const LOCKED = new Uint8Array([...new TextEncoder().encode("DOCLOCK1"), 1, 2, 3]);

describe("opening a .docier file", () => {
  it("opens first run's restore window with that file chosen, asking for its password", async () => {
    shell.opened = { name: "career.docier", bytes: LOCKED };
    const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Onboarding>[0]["initialProfile"] };
    render(<Onboarding initialProfile={me.profile} onFinished={() => {}} onRestored={() => {}} />);
    expect(await screen.findByText("Your career, profile and files come back from the backup, and you go straight to Home.")).toBeTruthy();
    expect(screen.getByText("career.docier")).toBeTruthy();
    expect(await screen.findByLabelText("Backup password", { selector: "input" })).toBeTruthy();
    expect(shell.taken).toBe(1);
  });

  it("opens Home's restore window when a file arrives while Docier is already open", async () => {
    await fetch("/api/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fullName: "Avery Tester" }),
    });
    const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Home>[0]["profile"] };
    const career = (await (await fetch("/api/history")).json()) as CareerFile;
    render(<Home profile={me.profile} career={career} careerError={null} onProfileSaved={() => {}} />);
    await screen.findByRole("heading", { name: "Start your story" });
    expect(screen.queryByRole("heading", { name: "Restore backup", hidden: true })).toBeNull();

    shell.opened = { name: "docier-backup.docier", bytes: LOCKED };
    await waitFor(() => expect(shell.listeners.length).toBeGreaterThan(0));
    for (const listener of shell.listeners) listener();
    expect(await screen.findByRole("heading", { name: "Restore backup", hidden: true })).toBeTruthy();
    expect(screen.getByText("docier-backup.docier")).toBeTruthy();
    expect(await screen.findByLabelText("Backup password", { selector: "input" })).toBeTruthy();
  });

  it("does nothing outside the desktop window", async () => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    shell.opened = { name: "career.docier", bytes: LOCKED };
    const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Onboarding>[0]["initialProfile"] };
    render(<Onboarding initialProfile={me.profile} onFinished={() => {}} onRestored={() => {}} />);
    await screen.findByRole("button", { name: "Already use Docier? Restore a backup" });
    expect(screen.queryByRole("heading", { name: "Restore backup", hidden: true })).toBeNull();
    expect(shell.taken).toBe(0);
  });
});
