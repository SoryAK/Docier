import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { markRestored, RestoredNotice, takeRestoredNotice } from "./restored-notice";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe("Restored notice", () => {
  it("says the backup is back once, after the reload a restore asked for", async () => {
    markRestored();
    render(<RestoredNotice />);
    expect(await screen.findByText("Your backup is back, with your career, profile and files.")).toBeTruthy();
    // Shown once: the next load doesn't repeat it.
    expect(takeRestoredNotice()).toBe(false);
  });

  it("shows nothing on an ordinary load", async () => {
    // The notice area outlives each render, so count what's there before.
    const before = screen.queryAllByText(/Your backup is back/).length;
    render(<RestoredNotice />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryAllByText(/Your backup is back/).length).toBe(before);
  });
});
