import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CareerFile } from "@core/career-file";
import { Home } from "./Home";
import { send } from "./test/career-page";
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

async function twoJobs() {
  await send("POST", "/api/history", {
    experience: [
      { company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true },
      { company: "Camden Clinic", title: "Nursing Assistant", startDate: "2015-06-01", endDate: "2018-12-01" },
    ],
  });
}

describe("Home as a workspace", () => {


  it("opens on the current role and switches when a bar is picked", async () => {
    await twoJobs();
    await showHome();
    const panel = await screen.findByRole("complementary", { name: "Selected role" });
    expect(within(panel).getByRole("heading", { level: 2 }).textContent).toBe("Registered Nurse");
    const hash = window.location.hash;
    const user = userEvent.setup();
    const timeline = screen.getByRole("region", { name: "Career timeline" });
    await user.click(within(timeline).getByRole("button", { name: /^Nursing Assistant/ }));
    await waitFor(() =>
      expect(
        within(screen.getByRole("complementary", { name: "Selected role" })).getByRole("heading", { level: 2 }).textContent,
      ).toBe("Nursing Assistant"),
    );
    expect(window.location.hash).toBe(hash);
  });

  it("folds the role panel to one line and keeps it folded", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const panel = await screen.findByRole("complementary", { name: "Selected role" });
    const fold = within(panel).getByRole("button", { name: "Fold role panel" });
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    await user.click(fold);
    expect(within(panel).getByRole("heading", { level: 2 }).textContent).toBe("Registered Nurse · Penn Medicine");
    expect(within(panel).queryByText(/Job$/)).toBeNull();
    expect(within(panel).queryByText("Dates")).toBeNull();
    expect(within(panel).queryByText("Open in Career History")).toBeNull();
    const unfold = within(panel).getByRole("button", { name: "Unfold role panel" });
    expect(unfold.getAttribute("aria-expanded")).toBe("false");
    expect(window.localStorage.getItem("docier:home-role-folded")).toBe("1");

    cleanup();
    await showHome();
    const again = await screen.findByRole("complementary", { name: "Selected role" });
    expect(within(again).getByRole("button", { name: "Unfold role panel" })).toBeTruthy();
    expect(within(again).queryByText("Dates")).toBeNull();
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

  it("unfolds when another role is picked", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const panel = await screen.findByRole("complementary", { name: "Selected role" });
    await user.click(within(panel).getByRole("button", { name: "Fold role panel" }));
    expect(within(panel).queryByText("Dates")).toBeNull();
    const timeline = screen.getByRole("region", { name: "Career timeline" });
    await user.click(within(timeline).getByRole("button", { name: /^Nursing Assistant/ }));
    await waitFor(() => expect(within(screen.getByRole("complementary", { name: "Selected role" })).getByText("Dates")).toBeTruthy());
    expect(within(screen.getByRole("complementary", { name: "Selected role" })).getByRole("heading", { level: 2 }).textContent).toBe(
      "Nursing Assistant",
    );
  });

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

  it("keeps the role you picked after the map and back", async () => {
    await twoJobs();
    const roles = ((await (await fetch("/api/work-map")).json()) as { roles: Array<{ id: string; title: string }> }).roles;
    const assistant = roles.find((role) => role.title === "Nursing Assistant")!;
    await send("POST", `/api/work-map/roles/${assistant.id}/locations`, { kind: "primary", label: "Camden Clinic", address: "Camden, NJ", latitude: 39.94, longitude: -75.12 });
    await showHome();
    const user = userEvent.setup();
    const timeline = await screen.findByRole("region", { name: "Career timeline" });
    await user.click(within(timeline).getByRole("button", { name: /^Nursing Assistant/ }));
    const panel = () => screen.getByRole("complementary", { name: "Selected role" });
    await waitFor(() => expect(within(panel()).getByRole("heading", { level: 2 }).textContent).toBe("Nursing Assistant"));
    await user.click(within(panel()).getByRole("button", { name: "Open map" }));
    await user.click(await screen.findByRole("button", { name: "Story" }));
    expect(within(await screen.findByRole("complementary", { name: "Selected role" })).getByRole("heading", { level: 2 }).textContent).toBe("Nursing Assistant");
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
    await user.click(within(screen.getByRole("complementary", { name: "Selected role" })).getByRole("button", { name: /Open in Career History/ }));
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

  it("doesn't reopen a role's settings when the role is opened again after going back", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    let panel = await screen.findByRole("complementary", { name: "Selected role" });
    await user.click(within(panel).getByRole("button", { name: "Edit role" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Back to Home, as the browser's Back would.
    window.location.hash = "";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    panel = await screen.findByRole("complementary", { name: "Selected role" });
    await user.click(within(panel).getByRole("button", { name: "Open in Career History" }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/history\//));
    // The role is shown again (a modal would hide it from the accessibility tree, so look in the page itself).
    await waitFor(() => expect(document.querySelector(".home-role")).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("dialog")).toBeNull();
  }, 15_000);

  it("opens a role's Shifts settings from the shift form", async () => {
    await twoJobs();
    await showHome();
    const user = userEvent.setup();
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    await within(schedule).findByText(/^Nothing scheduled/);
    await user.click(within(schedule).getByRole("button", { name: "Add to schedule" }));
    await user.click(within(schedule).getByRole("button", { name: "Shift" }));
    const form = await screen.findByRole("dialog", { name: "New shift" });
    await user.click(within(form).getByRole("button", { name: "Set up shifts for this role" }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/history\//));
    const settings = await screen.findByRole("dialog");
    expect(within(settings).getByRole("button", { name: "Add a shift" })).toBeTruthy();
  }, 15_000);

  it("puts the schedule above the role", async () => {
    await twoJobs();
    await showHome();
    const role = await screen.findByRole("complementary", { name: "Selected role" });
    const schedule = await screen.findByRole("region", { name: "Schedule" });
    expect(schedule.compareDocumentPosition(role) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
