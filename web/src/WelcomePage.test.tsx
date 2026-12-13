import { act, cleanup, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CareerFile } from "@core/career-file";
import { WelcomeTour } from "./WelcomeTour";
import { stubBrowser, useRealApp } from "./test/app-fetch";

const EMPTY = { jobs: [], schools: [] } as unknown as CareerFile;
const FRESH = { onboardingCompletedAt: "2026-12-13T12:00:00.000Z", welcomeSeenAt: null };

let server: ReturnType<typeof useRealApp>;
let stage: HTMLElement;

/** Whether the server has the welcome marked as seen. */
async function welcomeSeen() {
  const me = (await (await fetch("/api/me")).json()) as { profile: { welcomeSeenAt?: string | null } };
  return Boolean(me.profile.welcomeSeenAt);
}

beforeEach(() => {
  stubBrowser();
  server = useRealApp();
  window.location.hash = "#/";
  // Home's frame: the welcome takes its main area, as first run's steps do.
  // Home's own page (#/) puts its main area in .home-center, beside the side panel.
  document.body.innerHTML = `<div class="home-sheet"><section class="home-history"></section><div class="home-center"></div></div>`;
  stage = document.querySelector(".home-center")!;
});

afterEach(() => {
  cleanup();
  server.close();
  document.body.innerHTML = "";
  window.location.hash = "";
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
    await vi.waitFor(async () => expect(await welcomeSeen()).toBe(true));
  });

  it("goes when you open another page from the side panel, as exploring on your own", async () => {
    welcome();
    await screen.findByRole("heading", { name: "Welcome, Avery." });
    window.location.hash = "#/history";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await vi.waitFor(() => expect(screen.queryByRole("heading", { name: "Welcome, Avery." })).toBeNull());
    await vi.waitFor(async () => expect(await welcomeSeen()).toBe(true));
  });

  it("stays while switching between the welcome's own preview pages", async () => {
    window.location.hash = "#/welcome";
    welcome();
    await screen.findByRole("heading", { name: "Welcome, Avery." });
    window.location.hash = "#/welcome?empty";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(screen.getByRole("heading", { name: "Welcome, Avery." })).toBeTruthy();
    expect(await welcomeSeen()).toBe(false);
  });

  it("lands in Home's main area when Home replaces first run in the same moment", async () => {
    // First run's frame is on screen; Home takes its place as the welcome appears.
    document.body.innerHTML = `<div class="home-sheet"></div>`;
    const sheet = document.querySelector<HTMLElement>(".home-sheet")!;
    let finish = () => {};
    function Frame() {
      const [home, setHome] = useState(false);
      finish = () => setHome(true);
      return home ? (
        <>
          <div className="home-center" />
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
          />
        </>
      ) : (
        <main className="home-stage" />
      );
    }
    render(<Frame />, { container: sheet });
    act(() => finish());
    const heading = await screen.findByRole("heading", { name: "Welcome, Avery." });
    expect(document.querySelector(".home-center")!.contains(heading)).toBe(true);
  });
});
