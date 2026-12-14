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

async function twoJobs() {
  await send("POST", "/api/history", {
    experience: [
      { company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true },
      { company: "Camden Clinic", title: "Nursing Assistant", startDate: "2015-06-01", endDate: "2018-12-01" },
    ],
  });
}

describe("Home as a workspace", () => {
  it("names the current role in the header", async () => {
    await twoJobs();
    await showHome();
    const header = await screen.findByRole("region", { name: "Current role" });
    expect(within(header).getByText("Now")).toBeTruthy();
    expect(within(header).getByText("Registered Nurse · Penn Medicine")).toBeTruthy();
    expect(within(header).getByText("2 jobs")).toBeTruthy();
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
    const header = await screen.findByRole("region", { name: "Current role" });
    const user = userEvent.setup();
    await user.click(within(header).getByRole("button", { name: "Add role" }));
    await user.click(within(header).getByRole("button", { name: "School" }));
    // The school form is titled with its section, Education.
    expect(await screen.findByRole("dialog", { name: "New education" })).toBeTruthy();
  });

  it("keeps a page title for screen readers", async () => {
    await twoJobs();
    await showHome();
    await screen.findByRole("region", { name: "Current role" });
    expect(screen.getByRole("heading", { level: 1, name: "Home" })).toBeTruthy();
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
    const header = await screen.findByRole("region", { name: "Current role" });
    const user = userEvent.setup();
    await user.click(within(header).getByRole("button", { name: "Add role" }));
    expect(within(header).getByRole("button", { name: "Internship" })).toBeTruthy();
    // Tab through Job, Internship and School, and on out of the list.
    for (let step = 0; step < 4; step += 1) await user.tab();
    await waitFor(() => expect(within(header).queryByRole("button", { name: "Internship" })).toBeNull());
  });
});
