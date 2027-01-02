import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CareerFile } from "@core/career-file";
import { notNowUntil } from "@core/home-next-steps";
import { Home } from "./Home";
import { send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

let server: ReturnType<typeof useRealApp>;
let canvas: ReturnType<typeof fakeCanvas>;
let restoreFetch: (() => void) | null = null;
beforeEach(async () => {
  stubBrowser();
  server = useRealApp();
  canvas = fakeCanvas();
  window.localStorage.clear();
  await send("PUT", "/api/profile", { fullName: "Avery Tester" });
});
afterEach(() => {
  restoreFetch?.();
  restoreFetch = null;
  cleanup();
  canvas.restore();
  server.close();
  window.location.hash = "";
});

async function showHome() {
  const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Home>[0]["profile"] };
  const career = (await (await fetch("/api/history")).json()) as CareerFile;
  render(<Home profile={me.profile} career={career} careerError={null} onProfileSaved={() => {}} />);
}

async function twoJobs() {
  await send("POST", "/api/history", {
    experience: [
      { company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true },
      { company: "Camden Clinic", title: "Nursing Assistant", startDate: "2015-06-01", endDate: "2018-12-01" },
    ],
  });
}

function localToday() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function stored() {
  return ((await (await fetch("/api/home-step-set-asides")).json()) as { setAsides: Array<{ kind: string; until: string | null }> })
    .setAsides;
}

const ALL_KINDS = ["current", "story", "map", "workplace", "skills", "photo", "milestones"];

describe("Next steps set aside", () => {
  it("shows the steps when set-asides fail to load", async () => {
    await twoJobs();
    server.failWhen((method, path) => method === "GET" && path === "/api/home-step-set-asides");
    await showHome();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    expect(within(steps).getByText("Add skills to 2 roles")).toBeTruthy();
  });

  it("sets a step aside for 30 days", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    await user.click(within(steps).getByRole("button", { name: "More for Add skills to 2 roles" }));
    expect(within(steps).getByText("Hidden for 30 days")).toBeTruthy();
    await user.click(within(steps).getByRole("menuitem", { name: /^Not now/ }));
    await waitFor(() => expect(within(steps).queryByText("Add skills to 2 roles")).toBeNull());
    expect(within(steps).getByText("1 step set aside")).toBeTruthy();
    expect(await stored()).toEqual([{ kind: "skills", until: notNowUntil(localToday()) }]);
  });

  it("never suggests a step again", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    await user.click(within(steps).getByRole("button", { name: "More for Add skills to 2 roles" }));
    await user.click(within(steps).getByRole("menuitem", { name: "Don't suggest this again" }));
    await waitFor(() => expect(within(steps).getByText("1 step set aside")).toBeTruthy());
    expect(await stored()).toEqual([{ kind: "skills", until: null }]);
  });

  it("closes the menu on Escape", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    await user.click(within(steps).getByRole("button", { name: "More for Add skills to 2 roles" }));
    expect(within(steps).getByRole("menu")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(within(steps).queryByRole("menu")).toBeNull();
  });

  it("keeps Next steps filled when Escape only closes its More menu", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    await user.click(within(steps).getByRole("button", { name: "Fill the space with Next steps" }));
    await user.click(within(steps).getByRole("button", { name: "More for Add skills to 2 roles" }));
    await user.keyboard("{Escape}");
    expect(within(steps).queryByRole("menu")).toBeNull();
    expect(within(steps).getByRole("button", { name: "Restore Next steps" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(within(steps).getByRole("button", { name: "Fill the space with Next steps" })).toBeTruthy();
  });

  it("lists set-aside steps and brings one back", async () => {
    await twoJobs();
    await send("PUT", "/api/home-step-set-asides/skills", { until: null });
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    expect(within(steps).queryByText("Add skills to 2 roles")).toBeNull();
    await user.click(within(steps).getByRole("button", { name: "Show" }));
    expect(within(steps).getByText("Add skills to 2 roles")).toBeTruthy();
    await user.click(within(steps).getByRole("button", { name: "Bring back" }));
    await waitFor(() => expect(within(steps).getByText("Add skills to 2 roles")).toBeTruthy());
    expect(within(steps).queryByText(/set aside/)).toBeNull();
    expect(await stored()).toEqual([]);
  });

  it("doesn't let an older reload bring back a step just set aside", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    // The next set-aside read starts now but lands late, with the list from before the change.
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const base = globalThis.fetch;
    let held = false;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (!held && path === "/api/home-step-set-asides" && (init?.method ?? "GET") === "GET") {
        held = true;
        const early = base(input, init);
        await gate;
        return early;
      }
      return base(input, init);
    }) as typeof fetch;
    restoreFetch = () => {
      globalThis.fetch = base;
    };
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(held).toBe(true));
    await user.click(within(steps).getByRole("button", { name: "More for Add skills to 2 roles" }));
    await user.click(within(steps).getByRole("menuitem", { name: /^Not now/ }));
    await waitFor(() => expect(within(steps).queryByText("Add skills to 2 roles")).toBeNull());
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(within(steps).queryByText("Add skills to 2 roles")).toBeNull();
  });

  it("says when a step couldn't be set aside, and keeps it", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    server.failWhen((method, path) => method === "PUT" && path.startsWith("/api/home-step-set-asides/"));
    await user.click(within(steps).getByRole("button", { name: "More for Add skills to 2 roles" }));
    await user.click(within(steps).getByRole("menuitem", { name: /^Not now/ }));
    expect(await within(steps).findByText("That step couldn't be set aside. Try again.")).toBeTruthy();
    expect(within(steps).getByText("Add skills to 2 roles")).toBeTruthy();
    // Trying again works, and the note goes with the step.
    server.failWhen(null);
    await user.click(within(steps).getByRole("button", { name: "More for Add skills to 2 roles" }));
    await user.click(within(steps).getByRole("menuitem", { name: /^Not now/ }));
    await waitFor(() => expect(within(steps).queryByText("Add skills to 2 roles")).toBeNull());
    expect(within(steps).queryByText("That step couldn't be set aside. Try again.")).toBeNull();
  });

  it("moves a step aside even when the list can't be read again after", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    server.failWhen((method, path) => method === "GET" && path === "/api/home-step-set-asides");
    await user.click(within(steps).getByRole("button", { name: "More for Add skills to 2 roles" }));
    await user.click(within(steps).getByRole("menuitem", { name: /^Not now/ }));
    await waitFor(() => expect(within(steps).queryByText("Add skills to 2 roles")).toBeNull());
    expect(within(steps).queryByText("That step couldn't be set aside. Try again.")).toBeNull();
    // And back again, still without a fresh read.
    await user.click(within(steps).getByRole("button", { name: "Show" }));
    await user.click(within(steps).getByRole("button", { name: "Bring back" }));
    expect(await within(steps).findByText("Add skills to 2 roles")).toBeTruthy();
  });

  it("doesn't let a late failed reread undo a newer change", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    let puts = 0;
    let held = false;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const base = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (init?.method === "PUT" && path.startsWith("/api/home-step-set-asides/")) puts++;
      if ((init?.method ?? "GET") === "GET" && path === "/api/home-step-set-asides" && puts === 1 && !held) {
        held = true;
        await gate;
        return new Response("{}", { status: 500 });
      }
      return base(input, init);
    }) as typeof fetch;
    try {
      // The first Not now's reread hangs, then fails.
      await user.click(within(steps).getByRole("button", { name: "More for Add skills to 2 roles" }));
      await user.click(within(steps).getByRole("menuitem", { name: /^Not now/ }));
      await user.click(within(steps).getByRole("button", { name: "More for Add skills to 2 roles" }));
      await user.click(within(steps).getByRole("menuitem", { name: /^Not now/ }));
      await waitFor(() => expect(within(steps).queryByText("Add skills to 2 roles")).toBeNull());
      await user.click(within(steps).getByRole("button", { name: "Show" }));
      await user.click(within(steps).getByRole("button", { name: "Bring back" }));
      expect(await within(steps).findByRole("button", { name: /^Add skills to 2 roles/ })).toBeTruthy();
      release();
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(within(steps).getByRole("button", { name: /^Add skills to 2 roles/ })).toBeTruthy();
    } finally {
      globalThis.fetch = base;
    }
  });

  it("says when a step couldn't be brought back, and keeps it aside", async () => {
    await twoJobs();
    await send("PUT", "/api/home-step-set-asides/skills", { until: null });
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    server.failWhen((method, path) => method === "DELETE" && path.startsWith("/api/home-step-set-asides/"));
    await user.click(within(steps).getByRole("button", { name: "Show" }));
    await user.click(within(steps).getByRole("button", { name: "Bring back" }));
    expect(await within(steps).findByText("That step couldn't be brought back. Try again.")).toBeTruthy();
    expect(within(steps).getByText("1 step set aside")).toBeTruthy();
  });

  it("keeps the footer when every step is set aside", async () => {
    await twoJobs();
    for (const kind of ALL_KINDS) await send("PUT", `/api/home-step-set-asides/${kind}`, { until: null });
    await showHome();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    expect(within(steps).getByText(/steps set aside/)).toBeTruthy();
    expect(within(steps).getByRole("button", { name: "Show" })).toBeTruthy();
  });

  it("shows no steps until set-asides load", async () => {
    await twoJobs();
    await send("PUT", "/api/home-step-set-asides/skills", { until: null });
    const base = globalThis.fetch;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (path === "/api/home-step-set-asides" && (init?.method ?? "GET") === "GET") await gate;
      return base(input, init);
    }) as typeof fetch;
    restoreFetch = () => {
      globalThis.fetch = base;
    };
    await showHome();
    await screen.findByRole("region", { name: "Career timeline" });
    expect(screen.queryByRole("region", { name: "Next steps" })).toBeNull();
    release();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    expect(within(steps).queryByText("Add skills to 2 roles")).toBeNull();
  });


  it("returns focus to the More button when Escape closes the menu from an item", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    const more = within(steps).getByRole("button", { name: "More for Add skills to 2 roles" });
    await user.click(more);
    within(steps).getByRole("menuitem", { name: /^Not now/ }).focus();
    await user.keyboard("{Escape}");
    expect(within(steps).queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(more);
  });

  it("moves focus to the Next steps heading after Not now and after Bring back", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    await user.click(within(steps).getByRole("button", { name: "More for Add skills to 2 roles" }));
    await user.click(within(steps).getByRole("menuitem", { name: /^Not now/ }));
    await waitFor(() => expect(within(steps).queryByText("Add skills to 2 roles")).toBeNull());
    const heading = within(steps).getByRole("heading", { name: "Next steps" });
    expect(document.activeElement).toBe(heading);
    await user.click(within(steps).getByRole("button", { name: "Show" }));
    await user.click(within(steps).getByRole("button", { name: "Bring back" }));
    await waitFor(() => expect(within(steps).getByText("Add skills to 2 roles")).toBeTruthy());
    expect(document.activeElement).toBe(heading);
  });
});
