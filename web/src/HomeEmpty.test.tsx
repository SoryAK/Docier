import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CareerFile } from "@core/career-file";
import { Home } from "./Home";
import { pageSettings, send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

let server: ReturnType<typeof useRealApp>;
let canvas: ReturnType<typeof fakeCanvas>;
beforeEach(async () => {
  stubBrowser();
  server = useRealApp();
  canvas = fakeCanvas();
  window.localStorage.clear();
  await send("PUT", "/api/profile", { fullName: "Avery Tester" });
});
afterEach(() => {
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

describe("an empty career", () => {
  it("puts the side panel button right after the logo, above the panel it folds", async () => {
    await showHome();
    await screen.findByRole("heading", { name: "Start your story" });
    const start = document.querySelector(".home-bar-start")!;
    expect(start.querySelector(".home-bar-mark + .home-menu-btn")).toBeTruthy();
    expect(within(start as HTMLElement).getByRole("button", { name: /^(Collapse|Expand) menu$/ })).toBeTruthy();
    expect(document.querySelector(".home-bar-end .home-menu-btn")).toBeNull();
  });

  it("opens Home with the assistant panel closed", async () => {
    await showHome();
    await screen.findByRole("heading", { name: "Start your story" });
    expect(document.querySelector("aside.home-proforna.is-closed")).toBeTruthy();
  });

  it("offers the first job on Home, with a picture of what the page becomes", async () => {
    await showHome();
    const start = await screen.findByRole("region", { name: "Start your story" });
    expect(within(start).getByRole("button", { name: "Add your first job" })).toBeTruthy();
    expect(within(start).getByText("Your timeline, map and schedule fill in here as you add jobs.")).toBeTruthy();
  });

  it("says the job you're in now gets a schedule", async () => {
    await showHome();
    const start = await screen.findByRole("region", { name: "Start your story" });
    expect(
      within(start).getByText(
        "Add the jobs and schools you've had. Each one becomes part of your story, your map and, for the job you're in now, your schedule.",
      ),
    ).toBeTruthy();
  });

  it("puts the add buttons in the middle of the empty Career History list, once", async () => {
    window.location.hash = "#/history";
    await showHome();
    const addJob = await screen.findByRole("button", { name: "Add a job" });
    const start = addJob.closest(".pch-start")!;
    expect(start.closest(".pch-groups")).toBeTruthy();
    expect(within(start as HTMLElement).getByRole("button", { name: "Add a school" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add your first job" })).toBeNull();
    expect(screen.getByRole("button", { name: "Read a resume" })).toBeTruthy();
  });

  it("hides search and sort until there's something to search", async () => {
    window.location.hash = "#/history";
    await showHome();
    await screen.findByRole("button", { name: "Add a job" });
    expect(screen.queryByRole("textbox", { name: "Search career history" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Sort career history" })).toBeNull();
  });
});

describe("Publish with nothing to publish", () => {
  it("stays quiet until there's a job", async () => {
    await showHome();
    // The Relay icon in the top bar lights up when there's something worth publishing.
    const relay = await screen.findByRole("button", { name: /^Relay, / });
    expect(relay.className).not.toMatch(/is-lead/);
  });

  it("leads once there's a job", async () => {
    await send("POST", "/api/history", { experience: [{ company: "Keystone Foods", title: "Technician", startDate: "2017-06-01", isCurrent: true }] });
    await showHome();
    const relay = await screen.findByRole("button", { name: /^Relay, / });
    await waitFor(() => expect(relay.className).toMatch(/is-lead/));
  });
});

describe("previewing an empty career", () => {
  it("shows no zero totals or empty map, and tells the owner what fills the page", async () => {
    await pageSettings(["profile", "history", "map"]);
    window.location.hash = "#/history?preview=bio";
    await showHome();
    const center = await screen.findByRole("main", { name: "Career page preview" });
    expect(await within(center).findByText("Nothing is on your page yet. Add your first job and it shows here.")).toBeTruthy();
    expect(within(center).queryByText("Jobs")).toBeNull();
    expect(within(center).queryByText("Miles traveled")).toBeNull();
    expect(within(center).queryByRole("region", { name: "Map" })).toBeNull();
  });

  it("leaves out the location pin and Get to know me when there's nothing behind them", async () => {
    await pageSettings(["profile", "history"]);
    window.location.hash = "#/history?preview=bio";
    await showHome();
    await screen.findByRole("main", { name: "Career page preview" });
    await screen.findAllByText("Avery Tester");
    expect(screen.queryByRole("button", { name: "Request location" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Get to know me" })).toBeNull();
  });
});

describe("adding the first job", () => {
  async function openNewJob() {
    window.location.hash = "#/history";
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add a job" }));
    return { user, dialog: await screen.findByRole("dialog", { name: "New job" }) };
  }

  it("says the minimum and can be closed by name", async () => {
    const { dialog } = await openNewJob();
    expect(within(dialog).getByText("A title or an organization is enough to start.")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeTruthy();
  });

  it("reads a date typed the usual way", async () => {
    const { user, dialog } = await openNewJob();
    await user.type(within(dialog).getByRole("textbox", { name: /Title/ }), "Technician");
    await user.type(within(dialog).getByRole("textbox", { name: "Start" }), "March 2019");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New job" })).toBeNull());
    const roles = (await (await fetch("/api/work-map")).json()) as { roles: Array<{ startDate: string }> };
    expect(roles.roles[0]?.startDate).toBe("2019-03");
  });

  it("says so when a date can't be read", async () => {
    const { user, dialog } = await openNewJob();
    await user.type(within(dialog).getByRole("textbox", { name: /Title/ }), "Technician");
    await user.type(within(dialog).getByRole("textbox", { name: "Start" }), "last spring");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    expect(await within(dialog).findByText("Write the start as a month and year, like March 2019.")).toBeTruthy();
  });

  it("suggests places as you type, and pins the one you choose", async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith("/api/work-map/places?q=")) {
        const hit = { label: "Pittsburgh", address: "Pittsburgh, PA, USA", latitude: 40.44, longitude: -79.99 };
        return new Response(JSON.stringify({ place: hit, places: [hit], source: "openstreetmap", googleLookup: "unused" }), {
          headers: { "content-type": "application/json" },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;
    try {
      const { user, dialog } = await openNewJob();
      await user.type(within(dialog).getByRole("textbox", { name: /Title/ }), "Technician");
      await user.type(within(dialog).getByRole("combobox", { name: "Place" }), "Pitts");
      await user.click(await within(dialog).findByRole("option", { name: "Pittsburgh, PA, USA" }));
      expect((within(dialog).getByRole("combobox", { name: "Place" }) as HTMLInputElement).value).toBe("Pittsburgh, PA, USA");
      await user.click(within(dialog).getByRole("button", { name: "Add" }));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "New job" })).toBeNull());
      const map = (await (await realFetch("/api/work-map")).json()) as { roles: Array<{ locations: Array<{ latitude: number }> }> };
      await waitFor(async () => {
        const again = (await (await realFetch("/api/work-map")).json()) as typeof map;
        expect(again.roles[0]?.locations[0]?.latitude).toBe(40.44);
      });
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("a closed form stays closed", () => {
  it("doesn't reopen New job after a trip to the preview", async () => {
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add your first job" }));
    const dialog = await screen.findByRole("dialog", { name: "New job" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New job" })).toBeNull());
    await user.click(screen.getByRole("button", { name: "View menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Preview your career page" }));
    await user.click(await screen.findByRole("menuitem", { name: "This window" }));
    await screen.findByRole("main", { name: "Career page preview" });
    await user.click(screen.getByRole("button", { name: "Exit preview" }));
    await screen.findByRole("button", { name: "Add a job" });
    expect(screen.queryByRole("dialog", { name: "New job" })).toBeNull();
  });
});
