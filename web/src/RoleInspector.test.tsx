import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { RoleInspector } from "./RoleInspector";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

let server: ReturnType<typeof useRealApp>;
let canvas: ReturnType<typeof fakeCanvas>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
  canvas = fakeCanvas();
});
afterEach(() => {
  cleanup();
  canvas.restore();
  server.close();
});

async function baseRole(): Promise<WorkMapRole> {
  const id = await server.addRole("Giants Direct");
  const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
  return roles.find((item) => item.id === id)!;
}

const placed = {
  id: "loc1",
  label: "HQ",
  address: "1 Main St, Philadelphia",
  latitude: 39.95,
  longitude: -75.16,
  kind: "primary" as const,
  isPublic: true,
};

function show(role: WorkMapRole, handlers: { onOpen?: (t?: unknown) => void; onOpenMap?: () => void } = {}) {
  render(
    <RoleInspector
      role={role}
      laneLabel="Work"
      settings={null}
      onOpen={(handlers.onOpen ?? (() => {})) as never}
      onOpenMap={handlers.onOpenMap ?? (() => {})}
      folded={false}
      onFold={() => {}}
    />,
  );
}

describe("the selected role panel", () => {
  it("shows the role's dates, length and place", async () => {
    const role = { ...(await baseRole()), startDate: "2019-03-01", endDate: "2021-03-01", isCurrent: false, locationLabel: "Philadelphia, PA" };
    show(role);
    const panel = screen.getByRole("complementary", { name: "Selected role" });
    expect(panel.textContent).toContain("Work · Job");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Technician");
    expect(panel.textContent).toContain("Mar 2019 – Mar 2021");
    expect(panel.textContent).toContain("2y");
    expect(panel.textContent).toContain("Philadelphia, PA");
  });

  it("invites highlights when there are none, and opens the role at Achievements", async () => {
    const onOpen = vi.fn();
    show({ ...(await baseRole()), achievements: [] }, { onOpen });
    expect(screen.getByText("No highlights yet. What did you do here that you're proud of?")).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: "Add highlight" }));
    expect(onOpen).toHaveBeenCalledWith({ tab: "achievements" });
  });

  it("offers a place when there is none", async () => {
    const onOpen = vi.fn();
    show({ ...(await baseRole()), locationLabel: "", locations: [] }, { onOpen });
    expect(screen.getByText("This role has no place yet.")).toBeTruthy();
    const section = screen.getByRole("heading", { name: "Place" }).closest("section")!;
    expect(section.getAttribute("data-tour")).toBe("map");
    await userEvent.setup().click(screen.getByRole("button", { name: "Add place" }));
    expect(onOpen).toHaveBeenCalledWith({ tab: "overview" });
  });

  it("says a written place isn't on the map yet, rather than that there is none", async () => {
    show({ ...(await baseRole()), locationLabel: "Philadelphia, PA", locations: [] });
    expect(screen.getByText("Philadelphia, PA isn't on the map yet.")).toBeTruthy();
    expect(screen.queryByText("This role has no place yet.")).toBeNull();
    expect(screen.getByRole("button", { name: "Add place" })).toBeTruthy();
  });

  it("opens the role and its settings", async () => {
    const onOpen = vi.fn();
    show(await baseRole(), { onOpen });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Open in Career History" }));
    expect(onOpen).toHaveBeenLastCalledWith();
    await user.click(screen.getByRole("button", { name: "Edit role" }));
    expect(onOpen).toHaveBeenLastCalledWith({ settings: "basics" });
  });

  it("opens the full map from Place", async () => {
    const onOpenMap = vi.fn();
    const onOpen = vi.fn();
    show({ ...(await baseRole()), locations: [placed] }, { onOpenMap, onOpen });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Open map" }));
    expect(onOpenMap).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Edit place" }));
    expect(onOpen).toHaveBeenCalledWith({ tab: "overview" });
  });
});
