import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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

async function oneJob() {
  await send("POST", "/api/history", {
    experience: [{ company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true }],
  });
}

describe("Home with one job", () => {
  it("names the job in Next steps, with one control per step", async () => {
    await oneJob();
    await showHome();
    const missing = await screen.findByRole("region", { name: "Next steps" });
    expect(await within(missing).findByRole("button", { name: "Add skills to Penn Medicine" })).toBeTruthy();
    expect(within(missing).queryByText(/1 role/)).toBeNull();
  });

  it("puts three next steps under the timeline, most useful first, with the rest a click away", async () => {
    await oneJob();
    await showHome();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    const timeline = screen.getByRole("region", { name: "Career timeline" });
    expect(timeline.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Each row also says why; the step itself is its button (the "⋯" menu aside).
    const labels = () =>
      within(steps)
        .getAllByRole("listitem")
        .map((item) => item.querySelector(".home-ws-step-action")?.textContent?.replace("›", ""));
    expect(labels()).toEqual([
      "Write what you did for Penn Medicine",
      "Add a workplace to Penn Medicine",
      "Add skills to Penn Medicine",
    ]);
    const user = userEvent.setup();
    await user.click(within(steps).getByRole("button", { name: "Show all 5" }));
    expect(labels()).toHaveLength(5);
    await user.click(within(steps).getByRole("button", { name: "Show fewer" }));
    expect(labels()).toHaveLength(3);
  });
});

describe("jobs with a city and no pin", () => {
  it("go on the map from Next steps, with one click", async () => {
    server.close();
    server = useRealApp({ places: { lookup: async () => ({ label: "Camden", address: "Camden, New Jersey", latitude: 39.94, longitude: -75.12 }) } });
    await send("PUT", "/api/profile", { fullName: "Avery Tester" });
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Mechanic", organization: "Harbor Foods", locationLabel: "Camden, NJ", startDate: "2019-03" });
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Put Harbor Foods on the map" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Put Harbor Foods on the map" })).toBeNull());
    expect(screen.queryByRole("button", { name: "Add a workplace to Harbor Foods" })).toBeNull();
    // The role now has its place on the map, where the lookup found it.
    const placed = (await (await fetch("/api/work-map")).json()) as { roles: Array<{ organization: string; locations: Array<{ latitude: number; longitude: number }> }> };
    expect(placed.roles.find((role) => role.organization === "Harbor Foods")?.locations.map((place) => [place.latitude, place.longitude])).toEqual([[39.94, -75.12]]);
  });
});

describe("the New job form", () => {
  async function openNewJob() {
    window.location.hash = "#/history";
    await showHome();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add a job" }));
    return { user, dialog: await screen.findByRole("dialog", { name: "New job" }) };
  }

  it("asks whether you still work there right under Start, and drops End when you do", async () => {
    const { user, dialog } = await openNewJob();
    const fields = Array.from(dialog.querySelectorAll("input")).map((input) => input.getAttribute("aria-label") || input.labels?.[0]?.textContent || "");
    const start = fields.findIndex((name) => name.includes("Start"));
    expect(fields[start + 1]).toContain("I work here now");
    await user.click(within(dialog).getByRole("checkbox", { name: "I work here now" }));
    expect(within(dialog).queryByRole("textbox", { name: "End" })).toBeNull();
    await user.type(within(dialog).getByRole("textbox", { name: /Title/ }), "Registered Nurse");
    await user.type(within(dialog).getByRole("textbox", { name: "Start" }), "March 2019");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New job" })).toBeNull());
    const roles = (await (await fetch("/api/work-map")).json()) as { roles: Array<{ isCurrent: boolean }> };
    expect(roles.roles[0]?.isCurrent).toBe(true);
  });

  it("says the page shows the city and keeps the exact pin private", async () => {
    const { dialog } = await openNewJob();
    const place = within(dialog).getByRole("combobox", { name: "Place" });
    expect(place.getAttribute("aria-describedby")).toBeTruthy();
    expect(within(dialog).getByText("Your page shows the city. The exact pin stays private.")).toBeTruthy();
  });
});
