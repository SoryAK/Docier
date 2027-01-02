import { cleanup, render, waitFor } from "@testing-library/react";
import L from "leaflet";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  vi.restoreAllMocks();
});

describe("a job's map", () => {
  it("frames the job's first place once it is saved", async () => {
    const roleId = await server.addRole("Giants Direct");
    const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    const role = { ...roles.find((item) => item.id === roleId)!, locations: [] };
    const setView = vi.spyOn(L.Map.prototype, "setView");
    const { rerender } = render(<RoleView role={role} roles={[role]} onSaved={() => {}} />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    setView.mockClear();
    const placed: WorkMapRole = {
      ...role,
      locations: [{ id: "place-1", label: "Main", address: "1 Main St", latitude: 40.75, longitude: -73.99, kind: "primary", isPublic: false }],
    };
    rerender(<RoleView role={placed} roles={[placed]} onSaved={() => {}} />);
    await waitFor(() =>
      expect(setView.mock.calls.some(([center]) => {
        const point = L.latLng(center as L.LatLngExpression);
        return point.lat === 40.75 && point.lng === -73.99;
      })).toBe(true),
    );
  });
});
