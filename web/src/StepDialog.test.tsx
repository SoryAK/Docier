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

async function savedRoles() {
  return ((await (await fetch("/api/work-map")).json()) as {
    roles: Array<{ title: string; details: { summary: string; skills: string[] } }>;
  }).roles;
}

async function openStep(name: RegExp) {
  const steps = await screen.findByRole("region", { name: "Next steps" });
  const user = userEvent.setup();
  await user.click(within(steps).getByRole("button", { name }));
  return { user, dialog: await screen.findByRole("dialog") };
}

describe("The step dialog", () => {
  it("walks the roles one at a time", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    const bar = within(dialog).getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("1");
    expect(bar.getAttribute("aria-valuemax")).toBe("2");
    expect(within(dialog).getByText("1 of 2 · Registered Nurse")).toBeTruthy();
    expect(within(dialog).getByText(/Penn Medicine/)).toBeTruthy();
    expect(within(dialog).getByText(/Mar 2019/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText("What you did"), "Cared for patients.");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    expect(await within(dialog).findByText("2 of 2 · Nursing Assistant")).toBeTruthy();
  });

  it("saves what you did the way role settings do", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    await user.type(within(dialog).getByLabelText("What you did"), "Cared for patients.");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await within(dialog).findByText("2 of 2 · Nursing Assistant");
    const nurse = (await savedRoles()).find((role) => role.title === "Registered Nurse");
    expect(nurse?.details.summary).toBe("Cared for patients.");
  });

  it("closes after the last role and the count drops", async () => {
    await twoJobs();
    await showHome();
    let { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    await user.type(within(dialog).getByLabelText("What you did"), "One");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await within(dialog).findByText("2 of 2 · Nursing Assistant");
    await user.click(within(dialog).getByRole("button", { name: "Done for now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const steps = screen.getByRole("region", { name: "Next steps" });
    await waitFor(() => expect(within(steps).getByRole("button", { name: /^Write what you did for Camden Clinic/ })).toBeTruthy());

    ({ user, dialog } = await openStep(/^Write what you did for Camden Clinic/));
    await user.type(within(dialog).getByLabelText("What you did"), "Two");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(within(steps).queryByRole("button", { name: /Write what you did/ })).toBeNull());
  });

  it("skips a role without saving", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    await user.click(within(dialog).getByRole("button", { name: "Skip" }));
    expect(await within(dialog).findByText("2 of 2 · Nursing Assistant")).toBeTruthy();
    expect((await savedRoles()).every((role) => role.details.summary === "")).toBe(true);
  });

  it("saves skills as a list", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Add skills to 2 roles/);
    await user.type(within(dialog).getByLabelText("Skills"), "IV therapy, Triage");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await within(dialog).findByText("2 of 2 · Nursing Assistant");
    const nurse = (await savedRoles()).find((role) => role.title === "Registered Nurse");
    expect(nurse?.details.skills).toEqual(["IV therapy", "Triage"]);
  });

  it("keeps Save and next off while the answer is blank", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    const save = within(dialog).getByRole("button", { name: "Save and next" });
    expect(save.hasAttribute("disabled") || save.getAttribute("aria-disabled") === "true").toBe(true);
    await user.type(within(dialog).getByLabelText("What you did"), "   ");
    expect(save.hasAttribute("disabled") || save.getAttribute("aria-disabled") === "true").toBe(true);
  });

  it("keeps the role when a save fails", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    server.failWhen((method, path) => method === "PUT" && path.endsWith("/details"));
    await user.type(within(dialog).getByLabelText("What you did"), "Cared for patients.");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    expect(await within(dialog).findByText("That couldn't be saved. Try again.")).toBeTruthy();
    expect(within(dialog).getByText("1 of 2 · Registered Nurse")).toBeTruthy();
  });

  it("walks the roles it opened with", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    await user.type(within(dialog).getByLabelText("What you did"), "Cared for patients.");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await waitFor(() => expect(server.requests.filter((r) => r.path === "/api/work-map").length).toBeGreaterThan(1));
    expect(await within(dialog).findByText("2 of 2 · Nursing Assistant")).toBeTruthy();
    expect(within(dialog).getByRole("progressbar").getAttribute("aria-valuemax")).toBe("2");
  });

  it("opens the role for a photo step, as before", async () => {
    await twoJobs();
    await showHome();
    const steps = await screen.findByRole("region", { name: "Next steps" });
    const user = userEvent.setup();
    await user.click(within(steps).getByRole("button", { name: /^Show all/ }));
    await user.click(within(steps).getByRole("button", { name: /^Add a photo to/ }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/history\//));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
