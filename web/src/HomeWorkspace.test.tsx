import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
  it("shows Home's facts and names no role", async () => {
    await twoJobs();
    await showHome();
    const header = await screen.findByRole("banner", { name: "Home" });
    expect(within(header).getByText("2 jobs")).toBeTruthy();
    expect(within(header).queryByText("Now")).toBeNull();
    expect(within(header).queryByText("Registered Nurse · Penn Medicine")).toBeNull();
  });

  it("names no role with two current roles", async () => {
    await twoJobs();
    await send("POST", "/api/history", {
      experience: [{ company: "CodeBridge", title: "Volunteer Web Tutor", startDate: "2021-01-01", isCurrent: true }],
    });
    await showHome();
    const header = await screen.findByRole("banner", { name: "Home" });
    expect(within(header).queryByText(/more current/)).toBeNull();
  });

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

  it("adds a role from the header", async () => {
    await twoJobs();
    await showHome();
    const header = await screen.findByRole("banner", { name: "Home" });
    const user = userEvent.setup();
    await user.click(within(header).getByRole("button", { name: "Add role" }));
    await user.click(within(header).getByRole("button", { name: "School" }));
    // The school form is titled with its section, Education.
    expect(await screen.findByRole("dialog", { name: "New education" })).toBeTruthy();
  });

  it("opens a folded sidebar to add a role, since the form lives there", async () => {
    await twoJobs();
    window.localStorage.setItem("proforna.navCollapsed", "1");
    await showHome();
    const header = await screen.findByRole("banner", { name: "Home" });
    const user = userEvent.setup();
    await user.click(within(header).getByRole("button", { name: "Add role" }));
    await user.click(within(header).getByRole("button", { name: "Job" }));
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

  it("keeps a page title", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("banner", { name: "Home" });
    expect(screen.getByRole("heading", { level: 1, name: "Home" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1, name: "Home" })).toHaveLength(1);
  });

  it("keeps the status note in place before it has anything to say", async () => {
    await twoJobs();
    await showHome();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    expect(within(steps).getByRole("status")).toBeTruthy();
  });

  it("closes the Add role list when focus leaves it", async () => {
    await twoJobs();
    await showHome();
    const header = await screen.findByRole("banner", { name: "Home" });
    const user = userEvent.setup();
    await user.click(within(header).getByRole("button", { name: "Add role" }));
    expect(within(header).getByRole("button", { name: "Internship" })).toBeTruthy();
    // Tab through Job, Internship and School, and on out of the list.
    for (let step = 0; step < 4; step += 1) await user.tab();
    await waitFor(() => expect(within(header).queryByRole("button", { name: "Internship" })).toBeNull());
  });

  it("leaves out jobs when there are only schools", async () => {
    await send("POST", "/api/work-map/roles", { kind: "school", title: "BSN", organization: "Drexel University", startDate: "2012-09", endDate: "2016-06" });
    await showHome();
    const header = await screen.findByRole("banner", { name: "Home" });
    expect(within(header).getByText("1 school")).toBeTruthy();
    expect(within(header).queryByText(/jobs?$/)).toBeNull();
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
    await screen.findByRole("banner", { name: "Home" });
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Travel Nurse", organization: "Cooper", startDate: "2010-01", endDate: "2011-01" });
    document.dispatchEvent(new Event("visibilitychange"));
    const timeline = await screen.findByRole("region", { name: "Career timeline" });
    await within(timeline).findByRole("button", { name: /^Travel Nurse/ });
  });

  it("shows a role added elsewhere when you come back from a tool page", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("banner", { name: "Home" });
    const user = userEvent.setup();
    const nav = screen.getByRole("navigation", { name: "Main" });
    await user.click(within(nav).getByRole("button", { name: /My Tools/ }));
    await waitFor(() => expect(screen.queryByRole("banner", { name: "Home" })).toBeNull());
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Travel Nurse", organization: "Cooper", startDate: "2010-01", endDate: "2011-01" });
    await user.click(within(nav).getByRole("button", { name: /^Home/ }));
    const timeline = await screen.findByRole("region", { name: "Career timeline" });
    await within(timeline).findByRole("button", { name: /^Travel Nurse/ });
  });
});
