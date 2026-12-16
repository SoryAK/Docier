import { cleanup, render, screen, within } from "@testing-library/react";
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
