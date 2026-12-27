import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CareerFile } from "@core/career-file";
import { DEFAULT_HOME_LAYOUT } from "@core/home-panels";
import { closePanel, fillGroup, groupOf, toggleFold, type WorkspaceLayout } from "@core/workspace-layout";
import { Home } from "./Home";
import { useLayoutHold } from "./home-panels-store";
import { send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";
import { scheduleFirstLoaded, editFromCard, addKind } from "./test/schedule-view";

/** Where Home keeps its layout. */
const LAYOUT_KEY = "docier:workspace:home";
type HomeLayout = WorkspaceLayout<"timeline" | "steps" | "schedule" | "activity">;
const keptLayout = () => JSON.parse(window.localStorage.getItem(LAYOUT_KEY) ?? "null") as HomeLayout | null;
/** Another window keeps a layout; this one hears of it through a storage event. */
function otherWindow(layout: HomeLayout) {
  act(() => {
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    window.dispatchEvent(new StorageEvent("storage", { key: LAYOUT_KEY }));
  });
}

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

async function twoJobs() {
  await send("POST", "/api/history", {
    experience: [
      { company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true },
      { company: "Camden Clinic", title: "Nursing Assistant", startDate: "2015-06-01", endDate: "2018-12-01" },
    ],
  });
}

describe("Home as a workspace", () => {


  it("has no job card; a bar on the timeline opens that job's page", async () => {
    await twoJobs();
    await showHome();
    const timeline = await screen.findByRole("region", { name: "Career timeline" });
    expect(screen.queryByRole("complementary", { name: "Selected role" })).toBeNull();
    await userEvent.setup().click(within(timeline).getByRole("button", { name: /^Nursing Assistant/ }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/history\//));
  });

  it("closes the activity panel when the tour starts, so the Schedule card is not covered", async () => {
    await twoJobs();
    // The test page has no layout; give the tour's anchors a box so its steps count as on screen.
    const real = HTMLElement.prototype.getBoundingClientRect;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-tour") ? new DOMRect(10, 10, 200, 100) : real.call(this);
    });
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Open the assistant panel" }));
    expect(screen.getAllByRole("button", { name: "Close the assistant panel" }).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Help menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Take the tour" }));
    await waitFor(() => expect(screen.queryAllByRole("button", { name: "Open the assistant panel" }).length).toBeGreaterThan(0));
    expect(document.querySelector(".home-sheet")?.classList.contains("is-panel-closed")).toBe(true);
    expect(await screen.findByText("Your career at a glance")).toBeTruthy();
    rect.mockRestore();
  });

  it("hides a floating chat during the tour and brings it back after", async () => {
    await twoJobs();
    window.localStorage.setItem("proforna.assistant", JSON.stringify({ chat: "floating", last: "floating" }));
    const real = HTMLElement.prototype.getBoundingClientRect;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-tour") ? new DOMRect(10, 10, 200, 100) : real.call(this);
    });
    try {
      await showHome();
      expect(await screen.findByRole("dialog", { name: "Chat" })).toBeTruthy();
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Help menu" }));
      await user.click(screen.getByRole("menuitem", { name: "Take the tour" }));
      expect(await screen.findByText("Your career at a glance")).toBeTruthy();
      // Floating chat would sit over the Schedule card, and show through the tour's highlight.
      expect(screen.queryByRole("dialog", { name: "Chat" })).toBeNull();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByText("Your career at a glance")).toBeNull());
      expect(await screen.findByRole("dialog", { name: "Chat" })).toBeTruthy();
    } finally {
      rect.mockRestore();
    }
  }, 15_000);

  for (const [kept, what] of [
    [closePanel(DEFAULT_HOME_LAYOUT, "schedule"), "with Schedule closed"],
    [fillGroup(DEFAULT_HOME_LAYOUT, "g-activity"), "with Activity filling Home"],
  ] as const) {
    it(`shows the overview and Schedule during the tour ${what}, and the kept layout after`, async () => {
      await twoJobs();
      const raw = JSON.stringify(kept);
      window.localStorage.setItem(LAYOUT_KEY, raw);
      const real = HTMLElement.prototype.getBoundingClientRect;
      const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-tour") && !this.closest("[hidden]") ? new DOMRect(10, 10, 200, 100) : real.call(this);
      });
      try {
        await showHome();
        await screen.findByRole("region", { name: "Next steps" }).catch(() => screen.findByRole("region", { name: "Activity" }));
        const user = userEvent.setup();
        await user.click(screen.getByRole("button", { name: "Help menu" }));
        await user.click(screen.getByRole("menuitem", { name: "Take the tour" }));
        expect(await screen.findByText("Your career at a glance")).toBeTruthy();
        await user.click(screen.getByRole("button", { name: "Next" }));
        expect(await screen.findByText("Your schedule")).toBeTruthy();
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByText("Your schedule")).toBeNull());
        await waitFor(() =>
          kept.filled
            ? expect(screen.queryByRole("region", { name: "Career timeline" })).toBeNull()
            : expect(screen.queryByRole("region", { name: "Schedule" })).toBeNull(),
        );
        expect(window.localStorage.getItem(LAYOUT_KEY)).toBe(raw);
      } finally {
        rect.mockRestore();
      }
    }, 20_000);
  }

  it("each next step says why", async () => {
    await twoJobs();
    await showHome();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    const user = userEvent.setup();
    await user.click(within(steps).getByRole("button", { name: /^Show all/ }));
    expect(within(steps).getByText("No skills listed yet.")).toBeTruthy();
  });


  it("has no title row but keeps a page title", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("region", { name: "Next steps" });
    expect(screen.queryByRole("banner", { name: "Home" })).toBeNull();
    expect(screen.queryByText("2 jobs")).toBeNull();
    expect(screen.getAllByRole("heading", { level: 1, name: "Home" })).toHaveLength(1);
  });

  it("opens a folded sidebar to add a role, since the form lives there", async () => {
    await twoJobs();
    window.localStorage.setItem("proforna.navCollapsed", "1");
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add" }));
    await user.click(screen.getByRole("menuitem", { name: "Job" }));
    expect(await screen.findByRole("dialog", { name: "New job" })).toBeTruthy();
  }, 15_000);

  it("still knows a place wasn't found after opening a role and coming back", async () => {
    server.close();
    server = useRealApp({ places: { lookup: async () => null } });
    await send("PUT", "/api/profile", { fullName: "Avery Tester" });
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Mechanic", organization: "Harbor Foods", locationLabel: "Nowhere Street", startDate: "2019-03" });
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Driver", organization: "Bay Freight", startDate: "2016-03", endDate: "2018-01" });
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Put Harbor Foods on the map" }));
    const steps = () => screen.getByRole("region", { name: "Next steps" });
    await waitFor(() => expect(within(steps()).queryByRole("button", { name: "Put Harbor Foods on the map" })).toBeNull());
    // Open a role in Career History, then come back to Home.
    await user.click(within(screen.getByRole("region", { name: "Career timeline" })).getByRole("button", { name: /^Mechanic/ }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/history\//));
    await user.click(screen.getAllByRole("button", { name: "Home" })[0]!);
    await screen.findByRole("region", { name: "Next steps" });
    expect(within(steps()).queryByRole("button", { name: "Put Harbor Foods on the map" })).toBeNull();
  }, 15_000);

  it("still offers Read a resume on an empty Home", async () => {
    await showHome();
    expect(await screen.findByRole("button", { name: /Read a resume/ })).toBeTruthy();
  });

  it("keeps the status note in place before it has anything to say", async () => {
    await twoJobs();
    await showHome();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    expect(within(steps).getByRole("status")).toBeTruthy();
  });



  it("opens a next step's role without opening a folded sidebar", async () => {
    await twoJobs();
    window.localStorage.setItem("proforna.navCollapsed", "1");
    await showHome();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    const user = userEvent.setup();
    await user.click(within(steps).getByRole("button", { name: /^Show all/ }));
    await user.click(within(steps).getByRole("button", { name: "Add a photo to 2 roles" }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/history\//));
    expect(window.localStorage.getItem("proforna.navCollapsed")).toBe("1");
  });

  it("shows a shift added on the Schedule card in Activity right away", async () => {
    const added = await send("POST", "/api/work-map/roles", { kind: "job", title: "Nurse", organization: "Penn Medicine", startDate: "2022-03-01", isCurrent: true });
    const role = ((await added.json()) as { role: { id: string } }).role.id;
    await send("PUT", `/api/work-map/roles/${role}/work-setup`, { shifts: [{ name: "Night", start: "19:00", end: "07:00" }] });
    await showHome();
    const user = userEvent.setup();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    await scheduleFirstLoaded(schedule);
    expect(within(screen.getByRole("region", { name: "Activity" })).queryByText(/Next shift/)).toBeNull();
    await addKind(user, schedule, "Shift");
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("combobox", { name: "Shift" }));
    await user.click(await screen.findByRole("option", { name: "Night · 19:00–07:00" }));
    const t = new Date();
    t.setDate(t.getDate() + 1);
    const tomorrow = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
    fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: tomorrow } });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const activity = screen.getByRole("region", { name: "Activity" });
    expect(await within(activity).findByRole("button", { name: /Next shift · Penn Medicine.*Night, tomorrow 19:00–07:00/ })).toBeTruthy();
  }, 15_000);

  it("puts Activity under the schedule", async () => {
    await twoJobs();
    await showHome();
    const activity = await screen.findByRole("region", { name: "Activity" });
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    expect(schedule.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows a role added elsewhere when the window comes back", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("region", { name: "Career timeline" });
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Travel Nurse", organization: "Cooper", startDate: "2010-01", endDate: "2011-01" });
    document.dispatchEvent(new Event("visibilitychange"));
    const timeline = await screen.findByRole("region", { name: "Career timeline" });
    await within(timeline).findByRole("button", { name: /^Travel Nurse/ });
  });

  it("shows a role added elsewhere when you come back from a tool page", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("region", { name: "Career timeline" });
    const user = userEvent.setup();
    const nav = screen.getByRole("navigation", { name: "Main" });
    await user.click(within(nav).getByRole("button", { name: /My Tools/ }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Career timeline" })).toBeNull());
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Travel Nurse", organization: "Cooper", startDate: "2010-01", endDate: "2011-01" });
    await user.click(within(nav).getByRole("button", { name: /^Home/ }));
    const timeline = await screen.findByRole("region", { name: "Career timeline" });
    await within(timeline).findByRole("button", { name: /^Travel Nurse/ });
  });
});

describe("the top bar", () => {
  it("adds a school from the top bar", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add" }));
    await user.click(screen.getByRole("menuitem", { name: "School" }));
    // The school form is titled with its section, Education.
    expect(await screen.findByRole("dialog", { name: "New education" })).toBeTruthy();
    // It opens Career history, a large page; slow on a loaded machine.
  }, 15_000);

  it("leaves the career page preview to add a school", async () => {
    await twoJobs();
    // Career history opened in its preview, as the Preview menu does.
    window.location.hash = "#/history?preview=bio";
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add" }));
    await user.click(screen.getByRole("menuitem", { name: "School" }));
    expect(await screen.findByRole("dialog", { name: "New education" })).toBeTruthy();
  }, 15_000);

  it("keeps a saved folded sidebar when adding on a narrow window, where nothing is folded", async () => {
    await twoJobs();
    window.localStorage.setItem("proforna.navCollapsed", "1");
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add" }));
    await user.click(screen.getByRole("menuitem", { name: "Job" }));
    expect(await screen.findByRole("dialog", { name: "New job" })).toBeTruthy();
    expect(window.localStorage.getItem("proforna.navCollapsed")).toBe("1");
  }, 15_000);

  it("opens a folded sidebar on a wide window to add a job", async () => {
    await twoJobs();
    window.localStorage.setItem("proforna.navCollapsed", "1");
    // A wide window: the sidebar folds to a rail, and the add form lives in the sidebar.
    const narrow = window.matchMedia;
    window.matchMedia = ((query: string) => ({ ...narrow(query), matches: /min-width/.test(query) })) as typeof window.matchMedia;
    try {
      await showHome();
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: "Add" }));
      await user.click(screen.getByRole("menuitem", { name: "Job" }));
      expect(await screen.findByRole("dialog", { name: "New job" })).toBeTruthy();
      expect(window.localStorage.getItem("proforna.navCollapsed")).not.toBe("1");
    } finally {
      window.matchMedia = narrow;
    }
  }, 15_000);

  it("opens Requests on the tab picked", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^Requests/ }));
    await user.click(screen.getByRole("menuitem", { name: "History" }));
    const requests = await screen.findByRole("dialog", { name: "Requests" });
    // The window's tabs are its own navigation: the one showing is marked current.
    await waitFor(() => expect(within(requests).getByRole("button", { name: "History" }).getAttribute("aria-current")).toBe("true"));
  });

  it("shows how many requests wait", async () => {
    await twoJobs();
    // A page people ask to see, and one person asking through it, the way the public page sends it.
    await send("PUT", "/api/work-map/settings", { slug: "avery", visibility: "access-controlled", sections: ["profile", "history"] });
    expect((await send("POST", "/api/work-map/publish")).ok).toBe(true);
    const asked = await send("POST", "/api/public/avery/requests", { name: "Ava Chen", email: "ava@giants.example", message: "May I see it?" });
    expect(asked.ok).toBe(true);
    await showHome();
    const button = await screen.findByRole("button", { name: "Requests, 1 waiting on you" });
    expect(button.querySelector(".bar-pill-badge")?.textContent).toBe("1");
  });

  it("puts Add before Requests", async () => {
    await twoJobs();
    await showHome();
    const add = await screen.findByRole("button", { name: "Add" });
    const requests = screen.getByRole("button", { name: /^Requests/ });
    expect(add.compareDocumentPosition(requests) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("Import in the avatar row", () => {
  it("imports from the avatar row", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const button = await screen.findByRole("button", { name: "Import" });
    expect(button.getAttribute("title")).toBe("Import");
    await user.click(button);
    const menu = screen.getByRole("menu", { name: "Import" });
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((item) => item.getAttribute("aria-label"))).toEqual(["Read a resume…", "Restore a backup…"]);
    expect(within(menu).getByText("Adds new roles and updates saved ones")).toBeTruthy();
    await user.click(items[0]!);
    expect(await screen.findByRole("dialog", { name: "Import your resumes" })).toBeTruthy();
    // The resume import is a large window; its first opening in a run is slow on a loaded machine.
  }, 15_000);

  it("restores a backup from the avatar row", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Import" }));
    await user.click(screen.getByRole("menuitem", { name: "Restore a backup…" }));
    expect(await screen.findByRole("dialog", { name: "Restore backup" })).toBeTruthy();
  });

  it("closes the Import menu on Escape, back on its button", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const button = await screen.findByRole("button", { name: "Import" });
    await user.click(button);
    await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("menuitem"));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu", { name: "Import" })).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("closes the Import menu when Tab leaves it, and stays open moving within it", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const button = await screen.findByRole("button", { name: "Import" });
    await user.click(button);
    await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("menuitem"));
    const inside = button.parentElement!;
    // Through its items and back onto its button, the menu stays open.
    while (inside.contains(document.activeElement)) {
      expect(screen.getByRole("menu", { name: "Import" })).toBeTruthy();
      await user.tab();
    }
    await waitFor(() => expect(screen.queryByRole("menu", { name: "Import" })).toBeNull());
    // Escape after leaving doesn't pull focus back to Import.
    const away = document.activeElement;
    await user.keyboard("{Escape}");
    expect(document.activeElement).not.toBe(button);
    expect(document.activeElement).toBe(away);
  });

  it("keeps the Import menu open when focus goes nowhere, as a click does in some browsers", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Import" }));
    await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("menuitem"));
    // Pressing an item, the menu's heading, or leaving the window: focus moves to no element.
    fireEvent.blur(document.activeElement!, { relatedTarget: null });
    expect(screen.getByRole("menu", { name: "Import" })).toBeTruthy();
    await user.click(screen.getByRole("menuitem", { name: "Restore a backup…" }));
    expect(await screen.findByRole("dialog", { name: "Restore backup" })).toBeTruthy();
  });
});

describe("the Add shortcut", () => {
  it("Alt+N opens the Add menu", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("button", { name: "Add" });
    fireEvent.keyDown(document.body, { key: "n", code: "KeyN", altKey: true });
    expect(await screen.findByRole("menu", { name: "Add" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Job" })));
  });

  it("Alt+N leaves typing alone", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("button", { name: "Add" });
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    fireEvent.keyDown(field, { key: "n", code: "KeyN", altKey: true });
    expect(screen.queryByRole("menu", { name: "Add" })).toBeNull();
    field.remove();
  });

  it("Ctrl+N is not taken", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("button", { name: "Add" });
    const event = new KeyboardEvent("keydown", { key: "n", code: "KeyN", ctrlKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(screen.queryByRole("menu", { name: "Add" })).toBeNull();
  });
});

describe("the avatar row's two menus", () => {
  it("opening Import closes the account menu, and the other way round", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^Avery Tester/ }));
    expect(screen.getByRole("menu", { name: "Account" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Import" }));
    expect(screen.getByRole("menu", { name: "Import" })).toBeTruthy();
    expect(screen.queryByRole("menu", { name: "Account" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Avery Tester/ }));
    expect(screen.getByRole("menu", { name: "Account" })).toBeTruthy();
    expect(screen.queryByRole("menu", { name: "Import" })).toBeNull();
  }, 15_000);
});

describe("Home's panels", () => {
  const PANELS: Array<[string, string]> = [
    ["Career timeline", "Timeline"],
    ["Next steps", "Next steps"],
    ["Schedule", "Schedule"],
    ["Activity", "Activity"],
  ];

  it("each panel folds, fills and closes", async () => {
    await twoJobs();
    await showHome();
    for (const [region, title] of PANELS) {
      const panel = await screen.findByRole("region", { name: region });
      expect(within(panel).getByRole("button", { name: `Fold ${title}` })).toBeTruthy();
      expect(within(panel).getByRole("button", { name: `Fill the space with ${title}` })).toBeTruthy();
      expect(within(panel).getByRole("button", { name: `Close ${title}` })).toBeTruthy();
    }
  });

  it("a closed panel stays closed the next time", async () => {
    await twoJobs();
    await showHome();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    await userEvent.setup().click(within(schedule).getByRole("button", { name: "Close Schedule" }));
    expect(screen.queryByRole("region", { name: "Schedule" })).toBeNull();
    cleanup();
    await showHome();
    await screen.findByRole("region", { name: "Activity" });
    expect(screen.queryByRole("region", { name: "Schedule" })).toBeNull();
  });

  it("with every panel closed, says where they come back from", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    for (const [region, title] of PANELS) {
      const panel = await screen.findByRole("region", { name: region });
      await user.click(within(panel).getByRole("button", { name: `Close ${title}` }));
    }
    expect(await screen.findByText("All of Home's panels are closed. Bring them back from View.")).toBeTruthy();
  });

  it("keeps Schedule and a half-typed task when another window folds it, and folds once the form is done", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    await scheduleFirstLoaded(schedule);
    await addKind(user, schedule, "Task");
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Title/), "Call Mercy HR");
    otherWindow(toggleFold(DEFAULT_HOME_LAYOUT, "g-schedule"));
    expect((within(screen.getByRole("dialog")).getByLabelText(/^Title/) as HTMLInputElement).value).toBe("Call Mercy HR");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(within(screen.getByRole("region", { name: "Schedule" })).getByRole("button", { name: "Unfold Schedule" })).toBeTruthy());
  });

  it("keeps a Next steps dialog and what was typed when another window closes Next steps, and closes it once the dialog is done", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    await user.click(within(steps).getByRole("button", { name: /^Write what you did for/ }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^What you did/), "Ran the night shift");
    otherWindow(closePanel(DEFAULT_HOME_LAYOUT, "steps"));
    expect((within(screen.getByRole("dialog")).getByLabelText(/^What you did/) as HTMLTextAreaElement).value).toBe("Ran the night shift");
    expect(screen.getByRole("region", { name: "Next steps" })).toBeTruthy();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Done for now" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Next steps" })).toBeNull());
  });

  it("filling one panel hides the others until Restore", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const activity = await screen.findByRole("region", { name: "Activity" });
    await user.click(within(activity).getByRole("button", { name: "Fill the space with Activity" }));
    expect(screen.queryByRole("region", { name: "Schedule" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Next steps" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Career timeline" })).toBeNull();
    await user.click(within(screen.getByRole("region", { name: "Activity" })).getByRole("button", { name: "Restore Activity" }));
    expect(await screen.findByRole("region", { name: "Schedule" })).toBeTruthy();
  });

  it("a Restore made after another window filled a different panel leaves that panel filled", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await user.click(within(await screen.findByRole("region", { name: "Schedule" })).getByRole("button", { name: "Fill the space with Schedule" }));
    const restore = within(screen.getByRole("region", { name: "Schedule" })).getByRole("button", { name: "Restore Schedule" });
    // Another window fills Activity; this one hasn't heard yet.
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(fillGroup(DEFAULT_HOME_LAYOUT, "g-activity")));
    await user.click(restore);
    expect(keptLayout()!.filled).toBe("g-activity");
    expect(await screen.findByRole("region", { name: "Activity" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Schedule" })).toBeNull();
  });

  it("a Fold made after another window folded the same panel leaves it folded", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const fold = within(await screen.findByRole("region", { name: "Schedule" })).getByRole("button", { name: "Fold Schedule" });
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(toggleFold(DEFAULT_HOME_LAYOUT, "g-schedule")));
    await user.click(fold);
    expect(groupOf(keptLayout()!, "schedule")!.folded).toBe(true);
  });

  it("keeps what you typed in a panel when it fills and restores", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const activity = await screen.findByRole("region", { name: "Activity" });
    await user.click(within(activity).getByRole("button", { name: "Search activity" }));
    await user.type(within(activity).getByRole("searchbox", { name: "Search activity" }), "nurse");
    const fill = within(activity).getByRole("button", { name: "Fill the space with Activity" });
    await user.click(fill);
    const filled = screen.getByRole("region", { name: "Activity" });
    expect((within(filled).getByRole("searchbox", { name: "Search activity" }) as HTMLInputElement).value).toBe("nurse");
    // The same button, now Restore, keeps the keyboard's place.
    expect(document.activeElement).toBe(within(filled).getByRole("button", { name: "Restore Activity" }));
    await user.click(within(filled).getByRole("button", { name: "Restore Activity" }));
    expect((within(screen.getByRole("region", { name: "Activity" })).getByRole("searchbox", { name: "Search activity" }) as HTMLInputElement).value).toBe("nurse");
  });

  it("Escape closes a form in a filled panel and leaves the panel filled", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    await user.click(within(schedule).getByRole("button", { name: "Fill the space with Schedule" }));
    const add = within(screen.getByRole("region", { name: "Schedule" })).getByRole("button", { name: "Add to schedule" });
    await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false));
    await user.click(add);
    await screen.findByRole("dialog", { name: "New event" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("region", { name: "Activity" })).toBeNull();
    expect(screen.getByRole("region", { name: "Schedule" })).toBeTruthy();
  });

  it("an empty Next steps holds no column, and Home is never blank", async () => {
    await twoJobs();
    // Next steps shows nothing until its set-asides load; hold them back.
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
    try {
      await showHome();
      const user = userEvent.setup();
      await user.click(within(await screen.findByRole("region", { name: "Career timeline" })).getByRole("button", { name: "Close Timeline" }));
      // The first column, holding only the empty Next steps, takes no room.
      expect(document.querySelectorAll(".home-ws-col:not([hidden])")).toHaveLength(1);
      await user.click(within(screen.getByRole("region", { name: "Schedule" })).getByRole("button", { name: "Close Schedule" }));
      await user.click(within(screen.getByRole("region", { name: "Activity" })).getByRole("button", { name: "Close Activity" }));
      expect(screen.getByText(/Bring them back from View\./)).toBeTruthy();
      release();
      expect(await screen.findByRole("region", { name: "Next steps" })).toBeTruthy();
    } finally {
      release();
      globalThis.fetch = base;
    }
  });

  it("Escape closes a menu in a filled panel and leaves the panel filled", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    await user.click(within(schedule).getByRole("button", { name: "Fill the space with Schedule" }));
    await user.click(within(screen.getByRole("region", { name: "Schedule" })).getByRole("button", { name: /^View: / }));
    await screen.findByRole("menu");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(screen.queryByRole("region", { name: "Activity" })).toBeNull();
  });

  it("keeps the tour's anchors on their panels", async () => {
    await twoJobs();
    await showHome();
    expect((await screen.findByRole("region", { name: "Career timeline" })).getAttribute("data-tour")).toBe("overview");
    expect((await screen.findByRole("region", { name: "Schedule" })).getAttribute("data-tour")).toBe("schedule");
  });
});

describe("View and Home's panels", () => {
  it("brings back a closed panel, and resets them all", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const activity = await screen.findByRole("region", { name: "Activity" });
    await user.click(within(activity).getByRole("button", { name: "Close Activity" }));
    expect(screen.queryByRole("region", { name: "Activity" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "View menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Show Activity" }));
    expect(await screen.findByRole("region", { name: "Activity" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "View menu" }));
    expect(screen.queryByRole("menuitem", { name: "Reset Home's panels" })).toBeNull();
    await user.keyboard("{Escape}");

    const schedule = screen.getByRole("region", { name: "Schedule" });
    await user.click(within(schedule).getByRole("button", { name: "Fold Schedule" }));
    await user.click(screen.getByRole("button", { name: "View menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Reset Home's panels" }));
    expect(within(screen.getByRole("region", { name: "Schedule" })).getByRole("button", { name: "Fold Schedule" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("Escape closes a top-bar menu and leaves a filled panel filled", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await user.click(within(await screen.findByRole("region", { name: "Schedule" })).getByRole("button", { name: "Fill the space with Schedule" }));
    await user.click(screen.getByRole("button", { name: "View menu" }));
    await screen.findByRole("menu");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(within(screen.getByRole("region", { name: "Schedule" })).getByRole("button", { name: "Restore Schedule" })).toBeTruthy();
  });

  it("shows a closed panel while another fills Home", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await user.click(within(await screen.findByRole("region", { name: "Activity" })).getByRole("button", { name: "Close Activity" }));
    await user.click(within(screen.getByRole("region", { name: "Schedule" })).getByRole("button", { name: "Fill the space with Schedule" }));
    await user.click(screen.getByRole("button", { name: "View menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Show Activity" }));
    expect(await screen.findByRole("region", { name: "Activity" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Schedule" })).getByRole("button", { name: "Fill the space with Schedule" })).toBeTruthy();
  });
});

describe("Moving Home's panels", () => {
  const regionNames = (column: Element) =>
    Array.from(column.querySelectorAll("section.home-panel:not([hidden])")).map((panel) => panel.getAttribute("aria-label") ?? panel.querySelector("h2")?.textContent);
  const columns = () => Array.from(document.querySelectorAll(".home-ws-col:not([hidden])"));

  async function move(user: ReturnType<typeof userEvent.setup>, panel: string, to: string) {
    await user.click(screen.getByRole("button", { name: `Move ${panel}` }));
    await user.click(await screen.findByRole("menuitem", { name: to }));
  }

  it("stacks Schedule with Activity from its Move menu, as tabs", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await screen.findByRole("region", { name: "Schedule" });
    await move(user, "Schedule", "Stack with Activity");
    const tabs = await screen.findByRole("tablist");
    expect(within(tabs).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Activity", "Schedule"]);
    expect(within(tabs).getByRole("tab", { name: "Schedule" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("button", { name: "Add to schedule" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Activity" })).toBeNull();
    await user.click(within(tabs).getByRole("tab", { name: "Activity" }));
    expect(await screen.findByRole("region", { name: "Activity" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Schedule" })).toBeNull();
  });

  it("puts Activity below Timeline", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await screen.findByRole("region", { name: "Next steps" });
    await move(user, "Activity", "Below Timeline");
    await waitFor(() => expect(regionNames(columns()[0])).toEqual(["Career timeline", "Activity", "Next steps"]));
    expect(regionNames(columns()[1])).toEqual(["Schedule"]);
  });

  it("makes a new column, and keeps the layout the next time Home opens", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await screen.findByRole("region", { name: "Next steps" });
    await move(user, "Schedule", "New column on the left");
    await waitFor(() => expect(columns()).toHaveLength(3));
    expect(regionNames(columns()[0])).toEqual(["Schedule"]);
    cleanup();
    await showHome();
    await screen.findByRole("region", { name: "Next steps" });
    expect(columns()).toHaveLength(3);
    expect(regionNames(columns()[0])).toEqual(["Schedule"]);
  });

  it("drops a dragged panel where the gold outline shows", async () => {
    await twoJobs();
    await showHome();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    fireEvent.dragStart(within(schedule).getByRole("heading", { name: "Schedule" }), { dataTransfer: { setData() {}, effectAllowed: "" } });
    const zone = await waitFor(() => {
      const found = document.querySelector('[data-drop="tab:g-activity"]');
      if (!found) throw new Error("no drop zone yet");
      return found;
    });
    fireEvent.dragOver(zone);
    await waitFor(() => expect(zone.textContent).toBe("Stack with Activity"));
    expect(zone.classList.contains("is-over")).toBe(true);
    fireEvent.drop(zone);
    const tabs = await screen.findByRole("tablist");
    expect(within(tabs).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Activity", "Schedule"]);
    expect(document.querySelector("[data-drop]")).toBeNull();
  });

  it("takes the gold outline away when the dragged panel leaves the place", async () => {
    await twoJobs();
    await showHome();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    fireEvent.dragStart(within(schedule).getByRole("heading", { name: "Schedule" }), { dataTransfer: { setData() {}, effectAllowed: "" } });
    const zone = await waitFor(() => {
      const found = document.querySelector('[data-drop="tab:g-activity"]');
      if (!found) throw new Error("no drop zone yet");
      return found;
    });
    fireEvent.dragOver(zone);
    await waitFor(() => expect(zone.classList.contains("is-over")).toBe(true));
    // The test DOM keeps no relatedTarget on a drag event, so it is set here.
    const leave = (to: Element | null) => {
      const event = createEvent.dragLeave(zone);
      Object.defineProperty(event, "relatedTarget", { value: to });
      fireEvent(zone, event);
    };
    // Moving onto the zone's own label is still over it.
    leave(zone.querySelector(".home-ws-drop-label"));
    expect(zone.classList.contains("is-over")).toBe(true);
    leave(schedule);
    await waitFor(() => expect(zone.classList.contains("is-over")).toBe(false));
    expect(zone.textContent).toBe("");
  });

  it("reads Home's panels kept before layouts", async () => {
    window.localStorage.setItem("docier:home-panels", JSON.stringify({ closed: ["timeline"], folded: ["schedule"] }));
    await twoJobs();
    await showHome();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    expect(within(schedule).getByRole("button", { name: "Unfold Schedule" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Career timeline" })).toBeNull();
    expect(window.localStorage.getItem("docier:home-panels")).toBeNull();
  });

  it("View → Show Timeline puts it back at the end of its column", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const timeline = await screen.findByRole("region", { name: "Career timeline" });
    await screen.findByRole("region", { name: "Next steps" });
    await user.click(within(timeline).getByRole("button", { name: "Close Timeline" }));
    await user.click(screen.getByRole("button", { name: "View menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Show Timeline" }));
    await waitFor(() => expect(regionNames(columns()[0])).toEqual(["Next steps", "Career timeline"]));
  });
});

describe("Undoing a change to Home's layout", () => {
  async function stackSchedule(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole("region", { name: "Schedule" });
    await user.click(screen.getByRole("button", { name: "Move Schedule" }));
    await user.click(await screen.findByRole("menuitem", { name: "Stack with Activity" }));
    await screen.findByRole("tablist");
  }

  it("says Moved Schedule, and Undo puts it back", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await stackSchedule(user);
    const note = await screen.findByText("Moved Schedule");
    await user.click(within(note.closest(".home-ws-note") as HTMLElement).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.queryByRole("tablist")).toBeNull());
    expect(screen.getByRole("region", { name: "Schedule" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Activity" })).toBeTruthy();
    expect(screen.queryByText("Moved Schedule")).toBeNull();
  });

  it("Ctrl+Z brings back a closed panel", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const activity = await screen.findByRole("region", { name: "Activity" });
    await user.click(within(activity).getByRole("button", { name: "Close Activity" }));
    expect(screen.getByText("Closed Activity")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(await screen.findByRole("region", { name: "Activity" })).toBeTruthy();
  });

  it("leaves Ctrl+Z to a text field", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await stackSchedule(user);
    await user.click(within(screen.getByRole("tablist")).getByRole("tab", { name: "Activity" }));
    const activity = await screen.findByRole("region", { name: "Activity" });
    await user.click(within(activity).getByRole("button", { name: "Search activity" }));
    const search = within(activity).getByRole("searchbox", { name: "Search activity" });
    // Not prevented: the field's own Undo takes back its text.
    expect(fireEvent.keyDown(search, { key: "z", ctrlKey: true })).toBe(true);
    expect(within(screen.getByRole("tablist")).getByRole("tab", { name: "Activity" }).getAttribute("aria-selected")).toBe("true");
    expect(within(screen.getByRole("region", { name: "Activity" })).getByRole("searchbox", { name: "Search activity" })).toBeTruthy();
  });

  it("undoes a fold without a note", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    await user.click(within(schedule).getByRole("button", { name: "Fold Schedule" }));
    expect(document.querySelector(".home-ws-note")).toBeNull();
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(await within(screen.getByRole("region", { name: "Schedule" })).findByRole("button", { name: "Fold Schedule" })).toBeTruthy();
  });
});

describe("Review fixes for moving panels", () => {
  async function stack(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole("region", { name: "Schedule" });
    await user.click(screen.getByRole("button", { name: "Move Schedule" }));
    await user.click(await screen.findByRole("menuitem", { name: "Stack with Activity" }));
    return screen.findByRole("tablist");
  }

  it("a filled side panel takes the whole width", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    await user.click(within(schedule).getByRole("button", { name: "Fill the space with Schedule" }));
    expect(document.querySelector(".home-ws-cols")!.classList.contains("is-one-column")).toBe(true);
  });

  it("a filled panel on the bottom strip takes the space", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await screen.findByRole("region", { name: "Activity" });
    await user.click(screen.getByRole("button", { name: "Move Activity" }));
    await user.click(await screen.findByRole("menuitem", { name: "Bottom strip" }));
    const activity = await screen.findByRole("region", { name: "Activity" });
    await user.click(within(activity).getByRole("button", { name: "Fill the space with Activity" }));
    expect((document.querySelector(".home-ws-cols") as HTMLElement).hidden).toBe(true);
    expect(document.querySelector(".home-ws-bottom")!.classList.contains("is-filled")).toBe(true);
  });

  it("the grip opens the Move menu, and only the title drags", async () => {
    await twoJobs();
    await showHome();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    expect(within(schedule).getByRole("button", { name: "Move Schedule" }).getAttribute("draggable")).toBeNull();
    expect(within(schedule).getByRole("heading", { name: "Schedule" }).getAttribute("draggable")).toBe("true");
  });

  it("arrow keys move between stacked tabs and keep the keyboard on them", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const tabs = await stack(user);
    within(tabs).getByRole("tab", { name: "Schedule" }).focus();
    await user.keyboard("{ArrowLeft}");
    expect(await screen.findByRole("region", { name: "Activity" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Activity"));
    expect(document.activeElement?.getAttribute("role")).toBe("tab");
    await user.keyboard("{ArrowRight}");
    expect(await screen.findByRole("region", { name: "Schedule" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Schedule"));
  });

  it("a dragged panel carries no text a search box would take", async () => {
    await twoJobs();
    await showHome();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    const types: string[] = [];
    fireEvent.dragStart(within(schedule).getByRole("heading", { name: "Schedule" }), {
      dataTransfer: { setData: (type: string) => types.push(type), effectAllowed: "" },
    });
    expect(types).not.toContain("text/plain");
  });
});

describe("Resizing Home's panels", () => {
  const stored = () => JSON.parse(window.localStorage.getItem("docier:workspace:home") ?? "null");
  const groupOf = (panel: string) => document.querySelector(`.home-ws-group:has(section[data-panel="${panel}"])`) as HTMLElement;

  it("has a gap beside the main column and under each panel", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("region", { name: "Schedule" });
    expect(screen.getByRole("separator", { name: "Resize Timeline column" }).getAttribute("aria-orientation")).toBe("vertical");
    expect(screen.getByRole("separator", { name: "Resize Timeline" }).getAttribute("aria-orientation")).toBe("horizontal");
    expect(screen.getByRole("separator", { name: "Resize Schedule" })).toBeTruthy();
    expect(screen.queryByRole("separator", { name: /Activity column/ })).toBeNull();
  });

  it("widens Schedule's column from the keyboard, and one Undo takes back every step", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await screen.findByRole("region", { name: "Schedule" });
    const gap = screen.getByRole("separator", { name: "Resize Timeline column" });
    gap.focus();
    await user.keyboard("{ArrowLeft}");
    const first = stored().columns[1].width;
    expect(first).toBeGreaterThanOrEqual(240);
    expect(await screen.findByText("Resized")).toBeTruthy();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(stored().columns[1].width).toBe(first + 32);
    await user.keyboard("{Control>}z{/Control}");
    await waitFor(() => expect(stored()).toBeNull());
  });

  it("sets a panel's height by dragging the gap under it, once, and Enter fits it to its content again", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("region", { name: "Schedule" });
    const gap = screen.getByRole("separator", { name: "Resize Schedule" });
    const real = HTMLElement.prototype.getBoundingClientRect;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("home-ws-group") ? new DOMRect(0, 0, 360, 300) : real.call(this);
    });
    try {
      fireEvent.pointerDown(gap, { pointerId: 1, clientX: 100, clientY: 300, button: 0 });
      fireEvent.pointerMove(gap, { pointerId: 1, clientX: 100, clientY: 350 });
      expect(groupOf("schedule").style.height).toBe("350px");
      expect(stored()).toBeNull();
      fireEvent.pointerUp(gap, { pointerId: 1, clientX: 100, clientY: 360 });
    } finally {
      rect.mockRestore();
    }
    const group = stored().columns[1].groups[0];
    expect(group.size).toBe(360);
    expect(groupOf("schedule").style.height).toBe("360px");
    screen.getByRole("separator", { name: "Resize Schedule" }).focus();
    await userEvent.setup().keyboard("{Enter}");
    await waitFor(() => expect(stored()).toBeNull());
    expect(groupOf("schedule").style.height).toBe("");
  });

  it("saves nothing when a drag is cancelled", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("region", { name: "Schedule" });
    const gap = screen.getByRole("separator", { name: "Resize Schedule" });
    fireEvent.pointerDown(gap, { pointerId: 1, clientX: 100, clientY: 300, button: 0 });
    fireEvent.pointerMove(gap, { pointerId: 1, clientX: 100, clientY: 380 });
    fireEvent.pointerCancel(gap, { pointerId: 1 });
    expect(stored()).toBeNull();
    expect(groupOf("schedule").style.height).toBe("");
  });

  it("fills each column from View, and has no gap under a column's last panel then", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await screen.findByRole("region", { name: "Schedule" });
    await user.click(screen.getByRole("button", { name: "View menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Fill each column" }));
    expect(stored().fill).toBe(true);
    expect(document.querySelector(".home-ws-cols")!.classList.contains("is-fill")).toBe(true);
    expect(screen.getByRole("separator", { name: "Resize Schedule" })).toBeTruthy();
    expect(screen.queryByRole("separator", { name: "Resize Activity" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "View menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Fit panels to their content" }));
    await waitFor(() => expect(stored()).toBeNull());
  });

  it("hides every gap while a panel fills Home", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    await user.click(within(schedule).getByRole("button", { name: "Fill the space with Schedule" }));
    expect(screen.queryAllByRole("separator", { name: /^Resize/ })).toEqual([]);
  });
});

describe("What a gap says it resizes", () => {
  it("reports a panel's height as it is on the page, after the page is laid out", async () => {
    await twoJobs();
    const real = HTMLElement.prototype.getBoundingClientRect;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.dataset.group === "g-schedule" ? new DOMRect(0, 0, 360, 420) : real.call(this);
    });
    try {
      await showHome();
      await screen.findByRole("region", { name: "Schedule" });
      // A render that reads the page while drawing it sees nothing laid out yet; the gap must read it once it is.
      const gap = screen.getByRole("separator", { name: "Resize Schedule" });
      // Before focus, which reads the size again on its own.
      await waitFor(() => expect(gap.getAttribute("aria-valuenow")).toBe("420"));
      gap.focus();
    } finally {
      rect.mockRestore();
    }
  });
});

describe("Review fixes for resizing", () => {
  const stored = () => JSON.parse(window.localStorage.getItem("docier:workspace:home") ?? "null");

  it("moves a column gap from the width on the page, not a wider stored one the row can't give", async () => {
    await twoJobs();
    window.localStorage.setItem(
      "docier:workspace:home",
      JSON.stringify({
        columns: [
          { id: "main", groups: [{ id: "g-timeline", tabs: ["timeline"], active: "timeline" }, { id: "g-steps", tabs: ["steps"], active: "steps" }] },
          { id: "side", width: 1200, groups: [{ id: "g-schedule", tabs: ["schedule"], active: "schedule" }, { id: "g-activity", tabs: ["activity"], active: "activity" }] },
        ],
        bottom: null,
        filled: null,
      }),
    );
    const real = HTMLElement.prototype.getBoundingClientRect;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.dataset.col === "side") return new DOMRect(300, 0, 700, 600);
      if (this.dataset.col === "main") return new DOMRect(0, 0, 292, 600);
      return real.call(this);
    });
    try {
      await showHome();
      await screen.findByRole("region", { name: "Schedule" });
      const gap = screen.getByRole("separator", { name: "Resize Timeline column" });
      await waitFor(() => expect(gap.getAttribute("aria-valuenow")).toBe("700"));
      gap.focus();
      await userEvent.setup().keyboard("{ArrowRight}");
      expect(stored().columns[1].width).toBe(684);
    } finally {
      rect.mockRestore();
    }
  });

  it("drops a drag's preview when the layout changes under it", async () => {
    await twoJobs();
    await showHome();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    const gap = screen.getByRole("separator", { name: "Resize Schedule" });
    fireEvent.pointerDown(gap, { pointerId: 1, clientX: 100, clientY: 300, button: 0 });
    fireEvent.pointerMove(gap, { pointerId: 1, clientX: 100, clientY: 380 });
    fireEvent.click(within(schedule).getByRole("button", { name: "Close Schedule" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Schedule" })).toBeNull());
    expect(stored().columns[1].groups.map((grp: { tabs: string[] }) => grp.tabs[0])).toEqual(["activity"]);
  });

  it("marks Fill's gaps apart from Fit's, so a narrow window can hide the ones that share", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    await screen.findByRole("region", { name: "Schedule" });
    expect(screen.getByRole("separator", { name: "Resize Schedule" }).classList.contains("is-share")).toBe(false);
    await user.click(screen.getByRole("button", { name: "View menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Fill each column" }));
    expect(screen.getByRole("separator", { name: "Resize Schedule" }).classList.contains("is-share")).toBe(true);
  });
});

/** Holds Home's layout as unfinished work does, so other windows' changes wait. */
function Holder() {
  useLayoutHold(true);
  return null;
}

describe("Resizing while Home's layout is held", () => {
  const grp = (id: string, panel: "timeline" | "steps" | "schedule" | "activity", extra: object = {}) => ({ id, tabs: [panel], active: panel, folded: false, ...extra });
  const withBottom = (bottom: ReturnType<typeof grp>, side: ReturnType<typeof grp>): HomeLayout =>
    ({ columns: [{ id: "main", groups: [grp("g-timeline", "timeline"), grp("g-steps", "steps")] }, { id: "side", groups: [side] }], bottom, filled: null }) as HomeLayout;

  it("keeps another window's change when a drag ends", async () => {
    await twoJobs();
    await showHome();
    render(<Holder />);
    await screen.findByRole("region", { name: "Schedule" });
    otherWindow(closePanel(DEFAULT_HOME_LAYOUT, "timeline"));
    const gap = screen.getByRole("separator", { name: "Resize Schedule" });
    fireEvent.pointerDown(gap, { pointerId: 1, clientX: 100, clientY: 300, button: 0 });
    fireEvent.pointerMove(gap, { pointerId: 1, clientX: 100, clientY: 350 });
    fireEvent.pointerUp(gap, { pointerId: 1, clientX: 100, clientY: 360 });
    const kept = keptLayout()!;
    expect(groupOf(kept, "timeline")).toBeNull();
    expect(groupOf(kept, "schedule")!.size).toBeDefined();
  });

  it("leaves a bottom strip another window has filled with a different panel", async () => {
    await twoJobs();
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(withBottom(grp("g-schedule", "schedule"), grp("g-activity", "activity"))));
    await showHome();
    render(<Holder />);
    await screen.findByRole("region", { name: "Schedule" });
    const theirs = withBottom(grp("g-activity", "activity", { size: 200 }), grp("g-schedule", "schedule"));
    otherWindow(theirs);
    const user = userEvent.setup();
    screen.getByRole("separator", { name: "Resize the bottom strip" }).focus();
    await user.keyboard("{ArrowUp}");
    expect(keptLayout()).toEqual(theirs);
    await user.keyboard("{Enter}");
    expect(keptLayout()).toEqual(theirs);
  });
});

describe("Fill's shares", () => {
  it("fills the column with a panel whose share was kept beside one now closed", async () => {
    await twoJobs();
    window.localStorage.setItem(
      LAYOUT_KEY,
      JSON.stringify({
        columns: [
          { id: "main", groups: [{ id: "g-timeline", tabs: ["timeline"], active: "timeline" }, { id: "g-steps", tabs: ["steps"], active: "steps" }] },
          { id: "side", groups: [{ id: "g-schedule", tabs: ["schedule"], active: "schedule", grow: 0.2667 }] },
        ],
        bottom: null,
        filled: null,
        fill: true,
      }),
    );
    await showHome();
    await screen.findByRole("region", { name: "Schedule" });
    const group = document.querySelector<HTMLElement>('.home-ws-group[data-group="g-schedule"]')!;
    expect(Number(group.style.getPropertyValue("--ws-grow"))).toBeCloseTo(1);
  });
});

describe("Four columns", () => {
  it("marks the row when each panel has its own column, so it stacks before the columns run out of room", async () => {
    await twoJobs();
    window.localStorage.setItem(
      LAYOUT_KEY,
      JSON.stringify({
        columns: (["timeline", "steps", "schedule", "activity"] as const).map((panel, i) => ({ id: i === 0 ? "main" : `c-${panel}`, groups: [{ id: `g-${panel}`, tabs: [panel], active: panel }] })),
        bottom: null,
        filled: null,
      }),
    );
    await showHome();
    await screen.findByRole("region", { name: "Schedule" });
    expect(document.querySelector(".home-ws-cols")!.classList.contains("is-four")).toBe(true);
  });
});

describe("Fill while Home's layout is held", () => {
  const grp = (id: string, panel: "timeline" | "steps" | "schedule" | "activity") => ({ id, tabs: [panel], active: panel, folded: false });

  it("leaves the shares of two panels another window has put a panel between", async () => {
    await twoJobs();
    window.localStorage.setItem(
      LAYOUT_KEY,
      JSON.stringify({ columns: [{ id: "main", groups: [grp("g-timeline", "timeline"), grp("g-steps", "steps")] }, { id: "side", groups: [grp("g-schedule", "schedule"), grp("g-activity", "activity")] }], bottom: null, filled: null, fill: true }),
    );
    await showHome();
    render(<Holder />);
    await screen.findByRole("region", { name: "Schedule" });
    const theirs = {
      columns: [
        { id: "main", groups: [grp("g-timeline", "timeline")] },
        { id: "side", groups: [{ ...grp("g-schedule", "schedule"), grow: 1.2 }, grp("g-steps", "steps"), { ...grp("g-activity", "activity"), grow: 0.8 }] },
      ],
      bottom: null,
      filled: null,
      fill: true,
    } as HomeLayout;
    otherWindow(theirs);
    const real = HTMLElement.prototype.getBoundingClientRect;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("home-ws-group") ? new DOMRect(0, 0, 360, 300) : real.call(this);
    });
    try {
      const user = userEvent.setup();
      screen.getByRole("separator", { name: "Resize Schedule" }).focus();
      await user.keyboard("{ArrowDown}");
      expect(keptLayout()).toEqual(theirs);
      await user.keyboard("{Enter}");
      expect(keptLayout()).toEqual(theirs);
    } finally {
      rect.mockRestore();
    }
  });
});
