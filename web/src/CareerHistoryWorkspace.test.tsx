import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CareerFile } from "@core/career-file";
import type { WorkMapRole } from "@core/work-map";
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

async function add(kind: string, title: string, organization: string, careerGroup: string, startDate: string, endDate = "") {
  const body = { kind, title, organization, careerGroup, startDate, endDate, isCurrent: !endDate };
  return ((await (await send("POST", "/api/work-map/roles", body)).json()) as { role: { id: string } }).role.id;
}

async function seed() {
  const nurse = await add("job", "Charge Nurse", "Penn Medicine", "Care", "2021-03-01");
  const aide = await add("job", "Nursing Assistant", "Camden Clinic", "Care", "2015-06-01", "2018-12-01");
  const cook = await add("job", "Line Cook", "Harbor Kitchen", "Food", "2012-01-01", "2014-06-01");
  const intern = await add("internship", "Clinical Intern", "Penn Medicine", "", "2018-06-01", "2018-09-01");
  const bsn = await add("school", "BSN", "Drexel University", "", "2014-09-01", "2018-05-01");
  return { nurse, aide, cook, intern, bsn };
}

async function showHistory() {
  window.location.hash = "#/history";
  const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Home>[0]["profile"] };
  const career = (await (await fetch("/api/history")).json()) as CareerFile;
  render(<Home profile={me.profile} career={career} careerError={null} onProfileSaved={() => {}} />);
  return screen.findByRole("region", { name: "Overview" }, { timeout: 10_000 });
}

const roles = async () => ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;

describe("Career History's own page", () => {
  it("shows the overview instead of Home on Career History", async () => {
    await seed();
    const overview = await showHistory();
    expect(within(overview).getByText(/working/).closest("p")!.textContent).toMatch(
      /3 jobs, 1 internship and 1 school · 4 organizations/,
    );
    expect(screen.queryByRole("heading", { name: "Schedule" })).toBeNull();
    expect(screen.getByRole("region", { name: "Map" })).not.toBeNull();
  }, 15_000);

  it("filters to jobs from the caption", async () => {
    await seed();
    const overview = await showHistory();
    const user = userEvent.setup();
    const jobs = within(overview).getByRole("button", { name: "3 jobs" });
    await user.click(jobs);
    expect(jobs.getAttribute("aria-pressed")).toBe("true");
    expect(within(overview).getByRole("button", { name: /^BSN/ }).classList.contains("is-dimmed")).toBe(true);
    expect(within(overview).getByRole("button", { name: /^Charge Nurse/ }).classList.contains("is-dimmed")).toBe(false);
    await user.click(within(overview).getByRole("button", { name: "Show all" }));
    expect(within(overview).getByRole("button", { name: /^BSN/ }).classList.contains("is-dimmed")).toBe(false);
  }, 15_000);

  it("leaves a kind with no roles out of the caption", async () => {
    await add("job", "Line Cook", "Harbor Kitchen", "", "2012-01-01", "2014-06-01");
    const overview = await showHistory();
    const caption = within(overview).getByText(/working/).closest("p")!.textContent ?? "";
    expect(caption).toMatch(/1 job · 1 organization/);
    expect(caption).not.toMatch(/internship|school/);
  }, 15_000);

  it("renames a group from the Groups view", async () => {
    const { nurse, aide } = await seed();
    const overview = await showHistory();
    const user = userEvent.setup();
    await user.click(within(overview).getByRole("radio", { name: "Groups" }));
    await user.click(within(overview).getByRole("button", { name: "Rename Care" }));
    const input = within(overview).getByRole("textbox", { name: "New name for Care" });
    await user.clear(input);
    await user.type(input, "Nursing{Enter}");
    await waitFor(async () => {
      const after = await roles();
      expect(after.find((role) => role.id === nurse)!.careerGroup).toBe("Nursing");
      expect(after.find((role) => role.id === aide)!.careerGroup).toBe("Nursing");
    });
    expect(await within(overview).findByRole("button", { name: "Rename Nursing" })).not.toBeNull();
  }, 15_000);

  it("moves a role to another group", async () => {
    const { cook } = await seed();
    const overview = await showHistory();
    const user = userEvent.setup();
    await user.click(within(overview).getByRole("radio", { name: "Groups" }));
    await user.selectOptions(within(overview).getByRole("combobox", { name: "Move Line Cook to" }), "Care");
    await waitFor(async () => expect((await roles()).find((role) => role.id === cook)!.careerGroup).toBe("Care"));
  }, 15_000);

  it("hides a group from your page", async () => {
    await seed();
    const overview = await showHistory();
    const user = userEvent.setup();
    await user.click(within(overview).getByRole("button", { name: "Hide Food from your page" }));
    await waitFor(async () => {
      const saved = (await (await fetch("/api/work-map/settings")).json()) as { settings: { hiddenGroups: string[] } };
      expect(saved.settings.hiddenGroups).toEqual(["food"]);
    });
    expect(await within(overview).findByRole("button", { name: "Show Food on your page" })).not.toBeNull();
  }, 15_000);

  it("renames an organization", async () => {
    const { nurse, intern } = await seed();
    const overview = await showHistory();
    const user = userEvent.setup();
    await user.click(within(overview).getByRole("radio", { name: "Organizations" }));
    await user.click(within(overview).getByRole("button", { name: "Rename Penn Medicine" }));
    const input = within(overview).getByRole("textbox", { name: "New name for Penn Medicine" });
    await user.clear(input);
    await user.type(input, "Penn Health{Enter}");
    await waitFor(async () => {
      const after = await roles();
      expect(after.find((role) => role.id === nurse)!.organization).toBe("Penn Health");
      expect(after.find((role) => role.id === intern)!.organization).toBe("Penn Health");
    });
  }, 15_000);

  it("opens a role from a things-to-finish line", async () => {
    await seed();
    await showHistory();
    const user = userEvent.setup();
    const finish = screen.getByRole("region", { name: "Things to finish" });
    await user.click(within(finish).getByRole("button", { name: /Show/ }));
    const first = within(finish).getAllByRole("button").find((button) => !/Show|Hide/.test(button.textContent ?? ""))!;
    await user.click(first);
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/history\/.+/));
  }, 15_000);

  it("opens a role's page from the timeline", async () => {
    const { nurse } = await seed();
    const overview = await showHistory();
    const user = userEvent.setup();
    await user.click(within(overview).getByRole("button", { name: /^Charge Nurse/ }));
    await waitFor(() => expect(window.location.hash).toBe(`#/history/${nurse}`));
  }, 15_000);
});

describe("a new group from the Move menu", () => {
  it("won't take a role out of its group when no name is given, and can be cancelled", async () => {
    const { cook } = await seed();
    const overview = await showHistory();
    const user = userEvent.setup();
    await user.click(within(overview).getByRole("radio", { name: "Groups" }));
    await user.selectOptions(within(overview).getByRole("combobox", { name: "Move Line Cook to" }), "New group…");
    await user.click(within(overview).getByRole("button", { name: "Add" }));
    expect(within(overview).getByRole("textbox", { name: "New group for Line Cook" })).not.toBeNull();
    await user.click(within(overview).getByRole("button", { name: "Cancel" }));
    expect(within(overview).queryByRole("textbox", { name: "New group for Line Cook" })).toBeNull();
    expect((await roles()).find((role) => role.id === cook)!.careerGroup).toBe("Food");
  }, 15_000);
});

describe("page settings that didn't load", () => {
  it("says so, offers to try again, and keeps the page buttons off until they load", async () => {
    await seed();
    server.failWhen((method, path) => method === "GET" && path === "/api/work-map/settings");
    const overview = await showHistory();
    const user = userEvent.setup();
    const alert = await within(overview).findByRole("alert");
    expect(alert.textContent).toMatch(/page settings didn't load/i);
    expect((within(overview).getByRole("button", { name: "Hide Food from your page" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(overview).getByRole("radio", { name: "Groups" }));
    expect((within(overview).getAllByRole("button", { name: "Hide from page" })[0] as HTMLButtonElement).disabled).toBe(true);
    server.failWhen(null);
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(overview).queryByRole("alert")).toBeNull());
    const hide = within(overview).getAllByRole("button", { name: "Hide from page" })[0] as HTMLButtonElement;
    expect(hide.disabled).toBe(false);
  }, 15_000);
});

describe("Activity on Career History", () => {
  it("reads the shifts again when the window comes back into focus", async () => {
    await seed();
    await showHistory();
    const shiftReads = () => server.requests.filter((request) => request.method === "GET" && request.path === "/api/shifts").length;
    await waitFor(() => expect(shiftReads()).toBeGreaterThan(0));
    const before = shiftReads();
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(shiftReads()).toBeGreaterThan(before));
  }, 15_000);
});

type SavedSettings = { settings: Record<string, unknown> & { hiddenGroups?: string[] }; updatedAt: string | null };
const savedSettings = async () => (await (await fetch("/api/work-map/settings")).json()) as SavedSettings;
async function hideOnServer(hiddenGroups: string[]) {
  const { settings, updatedAt } = await savedSettings();
  expect((await send("PUT", "/api/work-map/settings", { ...settings, hiddenGroups, updatedAt })).ok).toBe(true);
}

describe("hiding a group when the page settings can't be read again", () => {
  it("keeps the saved change, and the next change is accepted", async () => {
    await seed();
    const overview = await showHistory();
    const user = userEvent.setup();
    const hide = within(overview).getByRole("button", { name: "Hide Food from your page" }) as HTMLButtonElement;
    await waitFor(() => expect(hide.disabled).toBe(false));
    server.failWhen((method, path) => method === "GET" && path === "/api/work-map/settings");
    await user.click(hide);
    const show = await within(overview).findByRole("button", { name: "Show Food on your page" });
    await user.click(show);
    expect(await within(overview).findByRole("button", { name: "Hide Food from your page" })).not.toBeNull();
    expect(within(overview).queryByText(/changed somewhere else/)).toBeNull();
    server.failWhen(null);
    expect((await savedSettings()).settings.hiddenGroups).toEqual([]);
  }, 15_000);
});

describe("page settings when the window comes back into focus", () => {
  it("reads them again, and an older read can't replace a newer one", async () => {
    await seed();
    const overview = await showHistory();
    await waitFor(() =>
      expect((within(overview).getByRole("button", { name: "Hide Food from your page" }) as HTMLButtonElement).disabled).toBe(false),
    );

    await hideOnServer(["food"]);
    window.dispatchEvent(new Event("focus"));
    expect(await within(overview).findByRole("button", { name: "Show Food on your page" })).not.toBeNull();

    // The next read is slow: it reads the settings now but answers only when let go.
    const appFetch = globalThis.fetch;
    let letGo: () => void = () => {};
    const gate = new Promise<void>((resolve) => (letGo = resolve));
    let held = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await appFetch(input, init);
      if ((init?.method ?? "GET") === "GET" && input === "/api/work-map/settings" && held++ === 0) await gate;
      return response;
    }) as typeof fetch;
    try {
      const reads = () => server.requests.filter((request) => request.method === "GET" && request.path === "/api/work-map/settings").length;
      const before = reads();
      window.dispatchEvent(new Event("focus"));
      await waitFor(() => expect(held).toBe(1));
      await hideOnServer([]);
      window.dispatchEvent(new Event("focus"));
      await waitFor(() => expect(reads()).toBeGreaterThanOrEqual(before + 3));
      expect(await within(overview).findByRole("button", { name: "Hide Food from your page" })).not.toBeNull();
      letGo();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(within(overview).getByRole("button", { name: "Hide Food from your page" })).not.toBeNull();
    } finally {
      letGo();
      globalThis.fetch = appFetch;
    }
  }, 20_000);
});

describe("a page setting saved while a newer one arrives from another window", () => {
  it("keeps the newer settings, not the older save's answer", async () => {
    await seed();
    const overview = await showHistory();
    const user = userEvent.setup();
    const hide = within(overview).getByRole("button", { name: "Hide Food from your page" }) as HTMLButtonElement;
    await waitFor(() => expect(hide.disabled).toBe(false));

    // The save reaches the server at once but its answer is held back.
    const appFetch = globalThis.fetch;
    let letGo: () => void = () => {};
    const gate = new Promise<void>((resolve) => (letGo = resolve));
    let held = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await appFetch(input, init);
      if (init?.method === "PUT" && input === "/api/work-map/settings" && held++ === 0) await gate;
      return response;
    }) as typeof fetch;
    try {
      await user.click(hide);
      await waitFor(() => expect(held).toBe(1));
      // Another window changes the settings after that save, and this window reads them on focus.
      await hideOnServer(["care"]);
      window.dispatchEvent(new Event("focus"));
      expect(await within(overview).findByRole("button", { name: "Show Care on your page" })).not.toBeNull();
      // Reading again after the save fails, so only the save's own answer could change what shows.
      server.failWhen((method, path) => method === "GET" && path === "/api/work-map/settings");
      letGo();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(within(overview).getByRole("button", { name: "Show Care on your page" })).not.toBeNull();
      expect(within(overview).getByRole("button", { name: "Hide Food from your page" })).not.toBeNull();
    } finally {
      letGo();
      globalThis.fetch = appFetch;
      server.failWhen(null);
    }
  }, 20_000);
});

describe("a page setting saved while a read on focus fails", () => {
  it("keeps the save's answer, and the next change is accepted", async () => {
    await seed();
    const overview = await showHistory();
    const user = userEvent.setup();
    const hide = within(overview).getByRole("button", { name: "Hide Food from your page" }) as HTMLButtonElement;
    await waitFor(() => expect(hide.disabled).toBe(false));

    // The save reaches the server at once but its answer is held back.
    const appFetch = globalThis.fetch;
    let letGo: () => void = () => {};
    const gate = new Promise<void>((resolve) => (letGo = resolve));
    let held = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await appFetch(input, init);
      if (init?.method === "PUT" && input === "/api/work-map/settings" && held++ === 0) await gate;
      return response;
    }) as typeof fetch;
    try {
      await user.click(hide);
      await waitFor(() => expect(held).toBe(1));
      // Reading fails from here on: the read on focus, and the one after the save.
      server.failWhen((method, path) => method === "GET" && path === "/api/work-map/settings");
      const failedReads = () => server.requests.filter((request) => request.method === "GET" && request.path === "/api/work-map/settings").length;
      const before = failedReads();
      window.dispatchEvent(new Event("focus"));
      await waitFor(() => expect(failedReads()).toBeGreaterThan(before));
      await new Promise((resolve) => setTimeout(resolve, 50));
      letGo();
      const show = await within(overview).findByRole("button", { name: "Show Food on your page" });
      await user.click(show);
      expect(await within(overview).findByRole("button", { name: "Hide Food from your page" })).not.toBeNull();
      expect(within(overview).queryByText(/changed somewhere else/)).toBeNull();
    } finally {
      letGo();
      globalThis.fetch = appFetch;
      server.failWhen(null);
    }
    expect((await savedSettings()).settings.hiddenGroups).toEqual([]);
  }, 20_000);
});
