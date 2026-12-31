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

type FullRole = {
  title: string;
  locationLabel: string;
  isCurrent: boolean;
  endDate: string;
  currentConfirmedAt: string | null;
  locations: Array<{ kind: string; latitude: number; longitude: number }>;
};

async function fullRoles() {
  return ((await (await fetch("/api/work-map")).json()) as { roles: FullRole[] }).roles;
}

/** A current role is unsure once a later job has come and gone. */
async function unsureCurrent() {
  await send("POST", "/api/history", {
    experience: [
      { company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true },
      { company: "Temp Co", title: "Locum", startDate: "2020-01-01", endDate: "2021-06-01" },
    ],
  });
}

/** Fills in everything but what you did, so that is each role's only step. */
async function onlyStoryLeft(id: string) {
  await send("POST", `/api/work-map/roles/${id}/locations`, { kind: "primary", label: "Clinic", address: "Philadelphia, PA", latitude: 39.95, longitude: -75.19 });
  await send("PUT", `/api/work-map/roles/${id}/details`, { skills: ["Triage"], milestones: [{ id: `m-${id}`, date: "2020-01", title: "Charge nurse", detail: "", isPublic: false }] });
  await send("POST", `/api/work-map/roles/${id}/media`, { url: "https://example.com/ward.jpg", title: "Ward" });
}

async function roleIds() {
  return ((await (await fetch("/api/work-map")).json()) as { roles: Array<{ id: string; title: string }> }).roles;
}

function localToday(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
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

  it("skips a role that is gone", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    const all = (await (await fetch("/api/work-map")).json()) as { roles: Array<{ id: string; title: string }> };
    const second = all.roles.find((role) => role.title === "Nursing Assistant")!;
    expect((await send("DELETE", `/api/work-map/roles/${second.id}`)).status).toBeLessThan(300);
    await user.type(within(dialog).getByLabelText("What you did"), "Cared for patients.");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("moves past a role that is gone to the next one", async () => {
    await twoJobs();
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Porter", organization: "City Hospital", startDate: "2012-01" });
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 3 roles/);
    const all = (await (await fetch("/api/work-map")).json()) as { roles: Array<{ id: string; title: string }> };
    const walked = within(dialog).getByText(/^1 of 3/).textContent;
    const gone = all.roles.find((role) => role.title === "Nursing Assistant")!;
    await send("DELETE", `/api/work-map/roles/${gone.id}`);
    await user.type(within(dialog).getByLabelText("What you did"), "Cared for patients.");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    expect(walked).toContain("Registered Nurse");
    expect(await within(dialog).findByText("3 of 3 · Porter")).toBeTruthy();
  });

  it("moves past several roles that are gone", async () => {
    await twoJobs();
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Porter", organization: "City Hospital", startDate: "2012-01" });
    await send("POST", "/api/work-map/roles", { kind: "job", title: "Cleaner", organization: "Mill Co", startDate: "2010-01" });
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 4 roles/);
    const all = (await (await fetch("/api/work-map")).json()) as { roles: Array<{ id: string; title: string }> };
    for (const title of ["Nursing Assistant", "Porter"]) {
      await send("DELETE", `/api/work-map/roles/${all.roles.find((role) => role.title === title)!.id}`);
    }
    await user.type(within(dialog).getByLabelText("What you did"), "Cared for patients.");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    expect(await within(dialog).findByText("4 of 4 · Cleaner")).toBeTruthy();
  });

  it("adds a workplace", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Add a workplace to 2 roles/);
    await user.type(within(dialog).getByLabelText("Workplace"), "Camden Clinic, Camden NJ");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await within(dialog).findByText("2 of 2 · Nursing Assistant");
    const nurse = (await fullRoles()).find((role) => role.title === "Registered Nurse");
    expect(nurse?.locationLabel).toBe("Camden Clinic, Camden NJ");
  });

  it("puts a chosen place on the map", async () => {
    server.close();
    server = useRealApp({
      places: { lookup: async () => ({ label: "Camden Clinic", address: "Camden, New Jersey", latitude: 39.94, longitude: -75.12 }) },
    });
    await send("PUT", "/api/profile", { fullName: "Avery Tester" });
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Add a workplace to 2 roles/);
    await user.type(within(dialog).getByLabelText("Workplace"), "Camden");
    await user.click(await within(dialog).findByRole("option", { name: "Camden, New Jersey" }, { timeout: 3000 }));
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await within(dialog).findByText("2 of 2 · Nursing Assistant");
    const nurse = (await fullRoles()).find((role) => role.title === "Registered Nurse");
    expect(nurse?.locationLabel).toBe("Camden, New Jersey");
    expect(nurse?.locations.map((place) => [place.kind, place.latitude, place.longitude])).toEqual([["primary", 39.94, -75.12]]);
  });

  it("keeps a current role current", async () => {
    await unsureCurrent();
    await showHome();
    const { user, dialog } = await openStep(/^Check Penn Medicine is still current/);
    expect(within(dialog).getByText("Still in this role?")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Save and next" })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Yes, still here" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const nurse = (await fullRoles()).find((role) => role.title === "Registered Nurse");
    expect(nurse?.currentConfirmedAt).toBe(localToday());
    expect(nurse?.isCurrent).toBe(true);
    const steps = screen.getByRole("region", { name: "Next steps" });
    await waitFor(() => expect(within(steps).queryByRole("button", { name: /still current/ })).toBeNull());
  });

  it("asks again when the role changed elsewhere before Yes, still here arrived", async () => {
    await unsureCurrent();
    await showHome();
    const { user, dialog } = await openStep(/^Check Penn Medicine is still current/);
    const nurseId = (await roleIds()).find((role) => role.title === "Registered Nurse")!.id;
    // In another view the role ends, then is current again.
    await send("PUT", `/api/work-map/roles/${nurseId}`, { isCurrent: false, endDate: "2024-02" });
    await send("PUT", `/api/work-map/roles/${nurseId}`, { isCurrent: true, endDate: "" });
    await user.click(within(dialog).getByRole("button", { name: "Yes, still here" }));
    expect(await within(dialog).findByText("This role changed since you opened it. Check it again.")).toBeTruthy();
    expect((await fullRoles()).find((role) => role.title === "Registered Nurse")?.currentConfirmedAt).toBeNull();
    // Answered again, about the role as it is now, it is taken.
    await user.click(within(dialog).getByRole("button", { name: "Yes, still here" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await fullRoles()).find((role) => role.title === "Registered Nurse")?.currentConfirmedAt).toBe(localToday());
  });

  it("ends a role at the month given", async () => {
    await unsureCurrent();
    await showHome();
    const { user, dialog } = await openStep(/^Check Penn Medicine is still current/);
    await user.click(within(dialog).getByRole("button", { name: "It ended" }));
    await user.type(within(dialog).getByLabelText("Ended"), "November 2026");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const nurse = (await fullRoles()).find((role) => role.title === "Registered Nurse");
    expect(nurse?.isCurrent).toBe(false);
    expect(nurse?.endDate).toBe("2026-11");
  });

  it("refuses an end it can't read or before the start", async () => {
    await unsureCurrent();
    await showHome();
    const { user, dialog } = await openStep(/^Check Penn Medicine is still current/);
    await user.click(within(dialog).getByRole("button", { name: "It ended" }));
    const ended = within(dialog).getByLabelText("Ended");
    await user.type(ended, "someday");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    expect(await within(dialog).findByText("Write the end as a month and year, like March 2019.")).toBeTruthy();
    await user.clear(ended);
    await user.type(ended, "February 2019");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    expect(await within(dialog).findByText("The end can't be before the start.")).toBeTruthy();
    const nurse = (await fullRoles()).find((role) => role.title === "Registered Nurse");
    expect(nurse?.isCurrent).toBe(true);
  });

  it("returns focus to the step's button when Done for now closes the dialog", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    await user.click(within(dialog).getByRole("button", { name: "Done for now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const steps = screen.getByRole("region", { name: "Next steps" });
    await waitFor(() =>
      expect(document.activeElement).toBe(within(steps).getByRole("button", { name: /^Write what you did for 2 roles/ })),
    );
  });

  it("focuses the card heading when the finished step goes away", async () => {
    await send("POST", "/api/history", {
      experience: [{ company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true }],
    });
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for Penn Medicine/);
    await user.type(within(dialog).getByLabelText("What you did"), "Cared.");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const steps = screen.getByRole("region", { name: "Next steps" });
    await waitFor(() => expect(within(steps).queryByRole("button", { name: /Write what you did/ })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(within(steps).getByRole("heading", { name: "Next steps" })));
  });

  it("keeps the role when its pin can't be saved, so it can be tried again", async () => {
    server.close();
    server = useRealApp({
      places: { lookup: async () => ({ label: "Camden Clinic", address: "Camden, New Jersey", latitude: 39.94, longitude: -75.12 }) },
    });
    await send("PUT", "/api/profile", { fullName: "Avery Tester" });
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Add a workplace to 2 roles/);
    await user.type(within(dialog).getByLabelText("Workplace"), "Camden");
    await user.click(await within(dialog).findByRole("option", { name: "Camden, New Jersey" }, { timeout: 3000 }));
    server.failWhen((method, path) => method === "POST" && path.endsWith("/locations"));
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    expect(await within(dialog).findByText("That couldn't be saved. Try again.")).toBeTruthy();
    expect(within(dialog).getByText(/^1 of 2/)).toBeTruthy();
    expect((within(dialog).getByLabelText("Workplace") as HTMLInputElement).value).toBe("Camden, New Jersey");
  });

  it("starts the next role blank when the role being answered is deleted elsewhere", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    await user.type(within(dialog).getByLabelText("What you did"), "Ran the night shift.");
    const all = (await (await fetch("/api/work-map")).json()) as { roles: Array<{ id: string; title: string }> };
    await send("DELETE", `/api/work-map/roles/${all.roles.find((role) => role.title === "Registered Nurse")!.id}`);
    // Coming back to the window reloads Home's roles, and the dialog skips the deleted one.
    window.dispatchEvent(new Event("focus"));
    expect(await within(dialog).findByText("2 of 2 · Nursing Assistant")).toBeTruthy();
    expect((within(dialog).getByLabelText("What you did") as HTMLTextAreaElement).value).toBe("");
  });

  it("lets a save that lands after its dialog closed leave a newer dialog open", async () => {
    await send("POST", "/api/history", {
      experience: [{ company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true }],
    });
    await showHome();
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const base = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (init?.method === "PUT" && path.endsWith("/details") && String(init.body).includes("Cared.")) await gate;
      return base(input, init);
    }) as typeof fetch;
    try {
      const { user, dialog } = await openStep(/^Write what you did for Penn Medicine/);
      await user.type(within(dialog).getByLabelText("What you did"), "Cared.");
      await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
      await user.click(within(dialog).getByRole("button", { name: "Done for now" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      const steps = screen.getByRole("region", { name: "Next steps" });
      await user.click(within(steps).getByRole("button", { name: /^Add skills to Penn Medicine/ }));
      const skills = await screen.findByRole("dialog");
      await user.type(within(skills).getByLabelText("Skills"), "Triage");
      release();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(screen.getByRole("dialog")).toBe(skills);
      expect((within(skills).getByLabelText("Skills") as HTMLTextAreaElement | HTMLInputElement).value).toBe("Triage");
    } finally {
      globalThis.fetch = base;
    }
  });

  it("keeps somewhere for focus when the very last step is done", async () => {
    await send("POST", "/api/history", {
      experience: [{ company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true }],
    });
    const id = ((await (await fetch("/api/work-map")).json()) as { roles: Array<{ id: string }> }).roles[0]!.id;
    // Everything but what you did is already there, so that is the only step.
    await send("POST", `/api/work-map/roles/${id}/locations`, { kind: "primary", label: "Penn Medicine", address: "Philadelphia, PA", latitude: 39.95, longitude: -75.19 });
    await send("PUT", `/api/work-map/roles/${id}/details`, { skills: ["Triage"], milestones: [{ id: "m1", date: "2020-01", title: "Charge nurse", detail: "", isPublic: false }] });
    await send("POST", `/api/work-map/roles/${id}/media`, { url: "https://example.com/ward.jpg", title: "Ward" });
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for Penn Medicine/);
    const steps = screen.getByRole("region", { name: "Next steps" });
    expect(within(steps).getAllByRole("listitem").length).toBe(1);
    await user.type(within(dialog).getByLabelText("What you did"), "Cared.");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const done = await screen.findByText("That was the last next step.");
    const region = done.closest("section") as HTMLElement;
    await waitFor(() => expect(document.activeElement).toBe(within(region).getByRole("heading", { name: "Next steps" })));
  });

  it("says nothing about a last step when the steps ran out some other way", async () => {
    await send("POST", "/api/history", {
      experience: [{ company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true }],
    });
    const id = ((await (await fetch("/api/work-map")).json()) as { roles: Array<{ id: string }> }).roles[0]!.id;
    await send("POST", `/api/work-map/roles/${id}/locations`, { kind: "primary", label: "Penn Medicine", address: "Philadelphia, PA", latitude: 39.95, longitude: -75.19 });
    await send("PUT", `/api/work-map/roles/${id}/details`, { skills: ["Triage"], milestones: [{ id: "m1", date: "2020-01", title: "Charge nurse", detail: "", isPublic: false }] });
    await send("POST", `/api/work-map/roles/${id}/media`, { url: "https://example.com/ward.jpg", title: "Ward" });
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for Penn Medicine/);
    await user.click(within(dialog).getByRole("button", { name: "Done for now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Written in the role's own settings instead, then Home reloads.
    await send("PUT", `/api/work-map/roles/${id}/details`, { summary: "Cared." });
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Next steps" })).toBeNull());
    expect(screen.queryByText("That was the last next step.")).toBeNull();
  });

  it("drops a save for a role deleted while it was saving, so the next role starts clean", async () => {
    await twoJobs();
    await showHome();
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const base = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (init?.method === "PUT" && path.endsWith("/details")) {
        await gate;
        return base(input, init);
      }
      return base(input, init);
    }) as typeof fetch;
    try {
      const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
      await user.type(within(dialog).getByLabelText("What you did"), "Ran the night shift.");
      await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
      const all = (await (await base("/api/work-map")).json()) as { roles: Array<{ id: string; title: string }> };
      await base(`/api/work-map/roles/${all.roles.find((role) => role.title === "Registered Nurse")!.id}`, { method: "DELETE" });
      window.dispatchEvent(new Event("focus"));
      expect(await within(dialog).findByText("2 of 2 · Nursing Assistant")).toBeTruthy();
      release();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(within(dialog).queryByText("That couldn't be saved. Try again.")).toBeNull();
      await user.type(within(dialog).getByLabelText("What you did"), "Lifted.");
      expect((within(dialog).getByRole("button", { name: "Save and next" }) as HTMLButtonElement).disabled).toBe(false);
    } finally {
      globalThis.fetch = base;
    }
  });

  it("adds the pin once when its save went through but the reply was lost", async () => {
    server.close();
    server = useRealApp({
      places: { lookup: async () => ({ label: "Camden Clinic", address: "Camden, New Jersey", latitude: 39.94, longitude: -75.12 }) },
    });
    await send("PUT", "/api/profile", { fullName: "Avery Tester" });
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Add a workplace to 2 roles/);
    await user.type(within(dialog).getByLabelText("Workplace"), "Camden");
    await user.click(await within(dialog).findByRole("option", { name: "Camden, New Jersey" }, { timeout: 3000 }));
    let lost = false;
    const base = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      const response = await base(input, init);
      if (init?.method === "POST" && path.endsWith("/locations") && !lost) {
        // The pin is stored, but its reply never arrives.
        lost = true;
        throw new TypeError("Failed to fetch");
      }
      return response;
    }) as typeof fetch;
    try {
      await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
      await within(dialog).findByText("That couldn't be saved. Try again.");
      await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
      await within(dialog).findByText("2 of 2 · Nursing Assistant");
    } finally {
      globalThis.fetch = base;
    }
    const nurse = (await fullRoles()).find((role) => role.title === "Registered Nurse");
    expect(nurse?.locations.length).toBe(1);
  });

  it("shows a workplace that saved even when its pin didn't", async () => {
    server.close();
    server = useRealApp({
      places: { lookup: async () => ({ label: "Camden Clinic", address: "Camden, New Jersey", latitude: 39.94, longitude: -75.12 }) },
    });
    await send("PUT", "/api/profile", { fullName: "Avery Tester" });
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Add a workplace to 2 roles/);
    await user.type(within(dialog).getByLabelText("Workplace"), "Camden");
    await user.click(await within(dialog).findByRole("option", { name: "Camden, New Jersey" }, { timeout: 3000 }));
    server.failWhen((method, path) => method === "POST" && path.endsWith("/locations"));
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await within(dialog).findByText("That couldn't be saved. Try again.");
    await user.click(within(dialog).getByRole("button", { name: "Done for now" }));
    // The workplace is written, so Home offers to put it on the map.
    const steps = screen.getByRole("region", { name: "Next steps" });
    expect(await within(steps).findByRole("button", { name: /^Put .* on the map/ })).toBeTruthy();
  });

  it("ends the walk when the roles after this one were deleted", async () => {
    await twoJobs();
    for (const role of await roleIds()) await onlyStoryLeft(role.id);
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    const gone = (await roleIds()).find((role) => role.title === "Nursing Assistant")!;
    await send("DELETE", `/api/work-map/roles/${gone.id}`);
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(screen.getByRole("region", { name: "Next steps" }).textContent).toContain("Penn Medicine"));
    await user.type(within(dialog).getByLabelText("What you did"), "Cared.");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("That was the last next step.")).toBeTruthy();
  });

  it("ends the walk when the roles after this one are deleted while it saves", async () => {
    await twoJobs();
    for (const role of await roleIds()) await onlyStoryLeft(role.id);
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let saved = () => {};
    const written = new Promise<void>((resolve) => (saved = resolve));
    const base = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (init?.method === "PUT" && path.endsWith("/details")) {
        const response = await base(input, init);
        saved();
        await gate;
        return response;
      }
      return base(input, init);
    }) as typeof fetch;
    try {
      await user.type(within(dialog).getByLabelText("What you did"), "Cared.");
      await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
      await written;
      const gone = (await roleIds()).find((role) => role.title === "Nursing Assistant")!;
      await base(`/api/work-map/roles/${gone.id}`, { method: "DELETE" });
      window.dispatchEvent(new Event("focus"));
      await new Promise((resolve) => setTimeout(resolve, 150));
      release();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(await screen.findByText("That was the last next step.")).toBeTruthy();
    } finally {
      globalThis.fetch = base;
    }
  });

  it("doesn't call a walk finished when its last role was skipped", async () => {
    await twoJobs();
    for (const role of await roleIds()) await onlyStoryLeft(role.id);
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    await user.type(within(dialog).getByLabelText("What you did"), "Cared.");
    await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
    await within(dialog).findByText("2 of 2 · Nursing Assistant");
    const steps = screen.getByRole("region", { name: "Next steps" });
    await waitFor(() => expect(within(steps).getByRole("button", { name: /^Write what you did for Camden Clinic/ })).toBeTruthy());
    await user.click(within(dialog).getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Written elsewhere afterwards: nothing is left, but this walk didn't finish it.
    const assistant = (await roleIds()).find((role) => role.title === "Nursing Assistant")!;
    await send("PUT", `/api/work-map/roles/${assistant.id}/details`, { summary: "Lifted." });
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Next steps" })).toBeNull());
    expect(screen.queryByText("That was the last next step.")).toBeNull();
  });

  it("keeps the last-step line when the set-aside list reloads before the roles", async () => {
    await send("POST", "/api/history", {
      experience: [{ company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true }],
    });
    await onlyStoryLeft((await roleIds())[0]!.id);
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for Penn Medicine/);
    let holdRoles = false;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const base = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (holdRoles && (init?.method ?? "GET") === "GET" && path === "/api/work-map") await gate;
      return base(input, init);
    }) as typeof fetch;
    try {
      await user.type(within(dialog).getByLabelText("What you did"), "Cared.");
      holdRoles = true;
      await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      // The set-aside list lands first; the roles come after.
      await new Promise((resolve) => setTimeout(resolve, 150));
      release();
      expect(await screen.findByText("That was the last next step.")).toBeTruthy();
    } finally {
      globalThis.fetch = base;
    }
  });

  it("keeps the dialog through a reload that lands while its last save is on its way", async () => {
    await send("POST", "/api/history", {
      experience: [{ company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true }],
    });
    await onlyStoryLeft((await roleIds())[0]!.id);
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for Penn Medicine/);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let saved = () => {};
    const written = new Promise<void>((resolve) => (saved = resolve));
    const base = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (init?.method === "PUT" && path.endsWith("/details")) {
        const response = await base(input, init);
        saved();
        await gate;
        return response;
      }
      return base(input, init);
    }) as typeof fetch;
    try {
      await user.type(within(dialog).getByLabelText("What you did"), "Cared.");
      await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
      await written;
      // Coming back to the window reloads Home, which now has nothing left to suggest.
      window.dispatchEvent(new Event("focus"));
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(screen.getByRole("dialog")).toBe(dialog);
      release();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      const done = await screen.findByText("That was the last next step.");
      const region = done.closest("section") as HTMLElement;
      await waitFor(() => expect(document.activeElement).toBe(within(region).getByRole("heading", { name: "Next steps" })));
    } finally {
      globalThis.fetch = base;
    }
  });

  it("focuses the next role's field when the walk moves on", async () => {
    await twoJobs();
    await showHome();
    const { user, dialog } = await openStep(/^Write what you did for 2 roles/);
    await user.click(within(dialog).getByRole("button", { name: "Skip" }));
    await within(dialog).findByText("2 of 2 · Nursing Assistant");
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByLabelText("What you did")));
  });
});

describe("A workplace pin on a page that isn't secure", () => {
  it("puts a chosen place on the map when the browser has no randomUUID, as over a phone's network address", async () => {
    server.close();
    server = useRealApp({
      places: { lookup: async () => ({ label: "Camden Clinic", address: "Camden, New Jersey", latitude: 39.94, longitude: -75.12 }) },
    });
    const real = Object.getOwnPropertyDescriptor(globalThis.crypto, "randomUUID");
    Object.defineProperty(globalThis.crypto, "randomUUID", { value: undefined, configurable: true });
    try {
      await send("PUT", "/api/profile", { fullName: "Avery Tester" });
      await twoJobs();
      await showHome();
      const { user, dialog } = await openStep(/^Add a workplace to 2 roles/);
      await user.type(within(dialog).getByLabelText("Workplace"), "Camden");
      await user.click(await within(dialog).findByRole("option", { name: "Camden, New Jersey" }, { timeout: 3000 }));
      await user.click(within(dialog).getByRole("button", { name: "Save and next" }));
      await within(dialog).findByText("2 of 2 · Nursing Assistant");
      const nurse = (await fullRoles()).find((role) => role.title === "Registered Nurse");
      expect(nurse?.locations.map((place) => [place.kind, place.latitude, place.longitude])).toEqual([["primary", 39.94, -75.12]]);
    } finally {
      if (real) Object.defineProperty(globalThis.crypto, "randomUUID", real);
      else delete (globalThis.crypto as { randomUUID?: unknown }).randomUUID;
    }
  });
});
