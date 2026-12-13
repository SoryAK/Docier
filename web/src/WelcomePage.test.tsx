import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CareerFile } from "@core/career-file";
import { WelcomeTour } from "./WelcomeTour";
import { stubBrowser } from "./test/app-fetch";

const EMPTY = { jobs: [], schools: [] } as unknown as CareerFile;
const FRESH = { onboardingCompletedAt: "2026-12-13T12:00:00.000Z", welcomeSeenAt: null };

let saves: unknown[];
let stage: HTMLElement;

beforeEach(() => {
  stubBrowser();
  window.location.hash = "#/";
  saves = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") saves.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ profile: {} }), { headers: { "content-type": "application/json" } });
    }),
  );
  // Home's frame: the welcome takes its main area, as first run's steps do.
  // Home's own page (#/) puts its main area in .home-center, beside the side panel.
  document.body.innerHTML = `<div class="home-sheet"><section class="home-history"></section><div class="home-center"></div></div>`;
  stage = document.querySelector(".home-center")!;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

function welcome() {
  return render(
    <WelcomeTour
      firstName="Avery"
      marks={FRESH}
      career={EMPTY}
      ready
      tourRequest={0}
      onBeforeTour={() => {}}
      onSaved={() => {}}
      onAddJob={() => {}}
      onGo={() => {}}
    />,
  );
}

describe("the welcome after first run", () => {
  it("is a page in Home's main area, not a window over everything", async () => {
    welcome();
    const heading = await screen.findByRole("heading", { name: "Welcome, Avery." });
    expect(stage.contains(heading)).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(stage).getByRole("button", { name: /Show me around/ })).toBeTruthy();
  });

  it("goes when you choose to explore on your own, and doesn't come back", async () => {
    const user = userEvent.setup();
    welcome();
    await user.click(await screen.findByRole("button", { name: "I'll explore on my own" }));
    expect(screen.queryByRole("heading", { name: "Welcome, Avery." })).toBeNull();
    expect(saves).toContainEqual({ welcomeSeen: true });
  });

  it("goes when you open another page from the side panel, as exploring on your own", async () => {
    welcome();
    await screen.findByRole("heading", { name: "Welcome, Avery." });
    window.location.hash = "#/history";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await vi.waitFor(() => expect(screen.queryByRole("heading", { name: "Welcome, Avery." })).toBeNull());
    expect(saves).toContainEqual({ welcomeSeen: true });
  });
});
