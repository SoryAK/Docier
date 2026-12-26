import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { RoleView } from "./RoleView";
import { stubBrowser, useRealApp } from "./test/app-fetch";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
});
afterEach(() => {
  cleanup();
  server.close();
});

describe("a job's page", () => {
  async function giants() {
    const roleId = await server.addRole("Giants Direct");
    const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    return { role: roles.find((item) => item.id === roleId)!, roles };
  }

  it("shows a job's parts together", async () => {
    const { role, roles } = await giants();
    render(<RoleView role={role} roles={roles} onSaved={() => {}} />);
    for (const name of ["Achievements", "Description", "Photos & events", "Map", "Colleagues", "Documents", "Places", "Setup", "Pay & benefits"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeTruthy();
    }
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("a request for a tab focuses its card", async () => {
    const { role, roles } = await giants();
    render(<RoleView role={role} roles={roles} onSaved={() => {}} focusRequest={{ kind: "tab", id: "colleagues", nonce: 1 }} />);
    const card = screen.getByRole("heading", { level: 2, name: "Colleagues" }).closest("section")!;
    expect(document.activeElement).toBe(card);
  });

  it("Pay opens in place and stays marked as yours alone", async () => {
    const { role, roles } = await giants();
    const user = userEvent.setup();
    render(<RoleView role={role} roles={roles} onSaved={() => {}} />);
    const card = screen.getByRole("heading", { level: 2, name: "Pay & benefits" }).closest("section")!;
    expect(within(card).getByLabelText("Only you see this")).toBeTruthy();
    const open = within(card).getByRole("button", { name: /Open/ });
    expect(open.getAttribute("aria-expanded")).toBe("false");
    await user.click(open);
    expect(open.getAttribute("aria-expanded")).toBe("true");
    expect(card.querySelector(".role-ws-fold-body")).not.toBeNull();
  });
});

describe("a job's achievements", () => {
  async function withSix() {
    const roleId = await server.addRole("Giants Direct");
    const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    const base = roles.find((item) => item.id === roleId)!;
    const lines = ["Cut downtime", "Rebuilt the line", "Trained six techs", "Wrote the PM plan", "Ran the audit", "Fixed the conveyor"];
    const role = { ...base, achievements: lines, achievementIds: lines.map((_, index) => `a${index}`) };
    return { role, roles };
  }

  it("the card keeps to four short rows and the rest open in a window", async () => {
    const { role, roles } = await withSix();
    const user = userEvent.setup();
    render(<RoleView role={role} roles={roles} onSaved={() => {}} />);
    const card = screen.getByRole("heading", { level: 2, name: "Achievements" }).closest("section")!;
    expect(within(card).getAllByRole("listitem")).toHaveLength(4);
    expect(within(card).queryByText("Fixed the conveyor")).toBeNull();
    expect(within(card).getAllByRole("button", { name: /Add an achievement/ })).toHaveLength(1);
    const dialog = document.querySelector<HTMLDialogElement>("dialog.role-achievements-window")!;
    expect(dialog.open).toBe(false);
    await user.click(within(card).getByRole("button", { name: "See all 6 achievements" }));
    expect(dialog.open).toBe(true);
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(6);
  });

  it("opening an achievement shows it in the window, and the card stays the same size", async () => {
    const { role, roles } = await withSix();
    const user = userEvent.setup();
    render(<RoleView role={role} roles={roles} onSaved={() => {}} />);
    const card = screen.getByRole("heading", { level: 2, name: "Achievements" }).closest("section")!;
    await user.click(within(card).getByRole("button", { name: /Rebuilt the line/ }));
    const dialog = document.querySelector<HTMLDialogElement>("dialog.role-achievements-window")!;
    expect(dialog.open).toBe(true);
    expect(within(card).getAllByRole("listitem")).toHaveLength(4);
  });

  it("a job with four or fewer has no See all", async () => {
    const { role, roles } = await withSix();
    render(<RoleView role={{ ...role, achievements: role.achievements.slice(0, 3), achievementIds: role.achievementIds!.slice(0, 3) }} roles={roles} onSaved={() => {}} />);
    const card = screen.getByRole("heading", { level: 2, name: "Achievements" }).closest("section")!;
    expect(within(card).getAllByRole("listitem")).toHaveLength(3);
    expect(within(card).queryByRole("button", { name: /See all/ })).toBeNull();
  });
});

describe("a job you still hold", () => {
  it("doesn't ask why you left until it has ended", async () => {
    await fetch("/api/history", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        experience: [
          { company: "Penn Medicine", title: "Registered Nurse", startDate: "2019-03-01", isCurrent: true },
          { company: "Mercy Hospital", title: "Nurse Aide", startDate: "2016-01-01", endDate: "2019-02-01" },
        ],
      }),
    });
    const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    const current = roles.find((role) => role.organization === "Penn Medicine")!;
    const ended = roles.find((role) => role.organization === "Mercy Hospital")!;
    const view = render(<RoleView role={current} roles={roles} onSaved={() => {}} />);
    expect(screen.queryByText(/why you left and whether/)).toBeNull();
    view.unmount();
    render(<RoleView role={ended} roles={roles} onSaved={() => {}} />);
    expect(screen.getByText(/why you left and whether/)).toBeTruthy();
  });
});

describe("a settings request", () => {
  it("opens role settings on Basics", async () => {
    const roleId = await server.addRole("Giants Direct");
    const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    render(
      <RoleView
        role={roles.find((item) => item.id === roleId)!}
        roles={roles}
        onSaved={() => {}}
        focusRequest={{ kind: "settings", id: "basics", nonce: 1 }}
      />,
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText(/Website/)).toBeTruthy();
  });
});

describe("a school's page", () => {
  async function school(details: Partial<WorkMapRole["details"]> = {}) {
    const roleId = await server.addRole("City College");
    const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    const base = roles.find((item) => item.id === roleId)!;
    const role: WorkMapRole = { ...base, kind: "school", details: { ...base.details, ...details } };
    return { role, roles: roles.map((item) => (item.id === roleId ? role : item)) };
  }

  it("shows the skills it holds when search asks for them", async () => {
    const { role, roles } = await school({ skills: ["Phlebotomy"] });
    render(<RoleView role={role} roles={roles} onSaved={() => {}} focusRequest={{ kind: "tab", id: "setup", nonce: 1 }} />);
    const card = screen.getByRole("heading", { level: 2, name: "Setup" }).closest("section")!;
    expect(document.activeElement).toBe(card);
    expect(within(card).getByText("Phlebotomy")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Pay & benefits" })).toBeNull();
  });

  /** A school saved as one, holding a skill and a piece of equipment, shown with its Setup card open. */
  async function savedSchool() {
    const put = (path: string, body: unknown) => fetch(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const created = await fetch("/api/work-map/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "school", title: "Nursing", organization: "City College", startDate: "2020-09-01" }),
    });
    const roleId = ((await created.json()) as { role: { id: string } }).role.id;
    await put(`/api/work-map/roles/${roleId}/work-setup`, { skills: ["Phlebotomy"] });
    await put(`/api/work-map/roles/${roleId}/gear`, { equipmentItems: [{ name: "Centrifuge", category: "machine" }] });
    const load = async () => ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    const roles = await load();
    const role = roles.find((item) => item.id === roleId)!;
    render(<RoleView role={role} roles={roles} onSaved={() => {}} focusRequest={{ kind: "tab", id: "setup", nonce: 1 }} />);
    const card = screen.getByRole("heading", { level: 2, name: "Setup" }).closest("section")!;
    return { roleId, card, load };
  }

  it("Edit on its skills opens the skills editor, and a change saves", async () => {
    const { roleId, card, load } = await savedSchool();
    const user = userEvent.setup();
    await user.click(within(card).getByRole("button", { name: "Edit skills" }));
    const dialog = await screen.findByRole("dialog");
    const skills = within(dialog).getByLabelText("Skills used");
    expect((skills as HTMLInputElement).value).toBe("Phlebotomy");
    await user.clear(skills);
    await user.type(skills, "Phlebotomy, Triage");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await load()).find((item) => item.id === roleId)!.details.skills).toEqual(["Phlebotomy", "Triage"]));
  });

  it("Edit on its equipment opens the equipment editor", async () => {
    const { card } = await savedSchool();
    const user = userEvent.setup();
    await user.click(within(card).getByRole("button", { name: "Edit equipment" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { level: 2, name: "Equipment" })).toBeTruthy();
    expect((within(dialog).getByLabelText("Name") as HTMLInputElement).value).toBe("Centrifuge");
  });

  it("offers only what a school holds, so no Edit falls back to Basics", async () => {
    const { card } = await savedSchool();
    for (const name of ["Schedule", "Shifts", "Team", "Growth", "Uniform"]) expect(within(card).queryByRole("region", { name })).toBeNull();
    const user = userEvent.setup();
    const buttons = within(card)
      .getAllByRole("button")
      .filter((button) => button.classList.contains("role-edit") || button.classList.contains("role-group-add"));
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      await user.click(button);
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).queryByRole("heading", { level: 2, name: "Basics" })).toBeNull();
      await user.click(within(dialog).getByRole("button", { name: /close/i }));
    }
  });

  /** A school that holds job-only Setup data, as a job switched to Education keeps it, with Setup open. */
  async function schoolWithJobSetup() {
    const put = (path: string, body: unknown) => fetch(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const created = await fetch("/api/work-map/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "school", title: "Nursing", organization: "City College", startDate: "2020-09-01" }),
    });
    const roleId = ((await created.json()) as { role: { id: string } }).role.id;
    await put(`/api/work-map/roles/${roleId}/work-setup`, {
      schedule: { type: "part-time", workMode: "onsite", hoursPerWeek: 20 },
      shifts: [{ name: "Lab", start: "08:00", end: "12:00" }],
      team: { department: "Biology", size: 4 },
      promotions: [{ title: "Lab lead", date: "2021-04" }],
      growth: "Ran the lab",
      share: { schedule: true, team: true, growth: true },
    });
    await put(`/api/work-map/roles/${roleId}/gear`, { uniform: "Scrubs", share: { uniform: true } });
    const load = async () => ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    const roles = await load();
    const role = roles.find((item) => item.id === roleId)!;
    render(<RoleView role={role} roles={roles} onSaved={() => {}} focusRequest={{ kind: "tab", id: "setup", nonce: 1 }} />);
    const card = screen.getByRole("heading", { level: 2, name: "Setup" }).closest("section")!;
    return { roleId, card, load };
  }

  it("still shows the job-only groups it holds, and each Edit opens its own editor", async () => {
    const { card } = await schoolWithJobSetup();
    const user = userEvent.setup();
    for (const [group, heading] of [
      ["Schedule", "Schedule"],
      ["Shifts", "Shifts"],
      ["Team", "Team"],
      ["Growth", "Skills"],
      ["Uniform", "Uniform"],
    ] as const) {
      expect(within(card).getByRole("region", { name: group })).toBeTruthy();
      await user.click(within(card).getByRole("button", { name: `Edit ${group.toLowerCase()}` }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByRole("heading", { level: 2, name: heading })).toBeTruthy();
      await user.click(within(dialog).getByRole("button", { name: /close/i }));
    }
  });

  it("can remove a held promotion and turn off sharing its schedule", async () => {
    const { roleId, card, load } = await schoolWithJobSetup();
    const user = userEvent.setup();
    await user.click(within(card).getByRole("button", { name: "Edit growth" }));
    let dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove Lab lead" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await load()).find((item) => item.id === roleId)!.details.promotions).toEqual([]));
    await user.click(within(dialog).getByRole("button", { name: /close/i }));
    await user.click(within(card).getByRole("button", { name: "Edit schedule" }));
    dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("switch", { name: /Show my schedule on my page/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await load()).find((item) => item.id === roleId)!.details.share.schedule).toBe(false));
  });

  it("can turn off showing its skills gained on its page from its Skills editor", async () => {
    const { roleId, load } = await savedSchool();
    await fetch(`/api/work-map/roles/${roleId}/work-setup`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ skills: ["Phlebotomy"], skillsGained: ["Triage"], share: { growth: true } }),
    });
    cleanup();
    const roles = await load();
    render(<RoleView role={roles.find((item) => item.id === roleId)!} roles={roles} onSaved={() => {}} focusRequest={{ kind: "settings", id: "growth", nonce: 1 }} />);
    const user = userEvent.setup();
    const dialog = await screen.findByRole("dialog");
    const toggle = within(dialog).getByRole("switch", { name: /skills gained on my page/i });
    await user.click(toggle);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await load()).find((item) => item.id === roleId)!.details.share.growth).toBe(false));
  });

  it("has no Setup card when it holds no skills or equipment", async () => {
    const { role, roles } = await school();
    render(<RoleView role={role} roles={roles} onSaved={() => {}} />);
    expect(screen.queryByRole("heading", { level: 2, name: "Setup" })).toBeNull();
  });
});
