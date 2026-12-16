import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HomeCenter } from "./HomeCenter";
import { send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

// Home's role list has two loaders: one when a role is saved (a new revision), and a
// quiet one when the window comes back into focus. These check how the two meet.
let server: ReturnType<typeof useRealApp>;
let canvas: ReturnType<typeof fakeCanvas>;
beforeEach(async () => {
  stubBrowser();
  server = useRealApp();
  canvas = fakeCanvas();
  window.localStorage.clear();
  await send("PUT", "/api/profile", { fullName: "Avery Tester" });
  await send("POST", "/api/work-map/roles", { kind: "job", title: "Mechanic", organization: "Harbor Foods", startDate: "2019-03", isCurrent: true });
});
afterEach(() => {
  cleanup();
  canvas.restore();
  server.close();
});

function center(revision: number, map = false) {
  return <HomeCenter revision={revision} focusRoleId={null} onSelectRole={() => {}} viewRequest={map ? { id: 1, updates: false, updateId: null } : null} />;
}

const timelineHas = (name: RegExp) => within(screen.getByRole("region", { name: "Career timeline" })).queryByRole("button", { name });

describe("Home's two role loaders", () => {
  it("doesn't let an older focus refresh undo a newer save's reload", async () => {
    const view = render(center(0));
    await waitFor(() => expect(timelineHas(/^Mechanic/)).not.toBeNull());

    // The focus refresh reads the roles now, but its answer is held back.
    const realFetch = globalThis.fetch;
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    let holding = true;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await realFetch(input, init);
      if (holding && String(input) === "/api/work-map") {
        holding = false;
        await held;
      }
      return response;
    }) as typeof fetch;
    try {
      window.dispatchEvent(new Event("focus"));
      await new Promise((resolve) => setTimeout(resolve, 50));
      // A role is saved, and the save's reload lands first.
      await send("POST", "/api/work-map/roles", { kind: "job", title: "Driver", organization: "Bay Freight", startDate: "2016-03", endDate: "2018-01" });
      view.rerender(center(1));
      await waitFor(() => expect(timelineHas(/^Driver/)).not.toBeNull());
      // Then the older refresh answers, without the new role.
      release();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(timelineHas(/^Driver/)).not.toBeNull();
    } finally {
      globalThis.fetch = realFetch;
    }
  }, 15_000);

  it("clears a failed reload's message once a refresh loads the roles", async () => {
    const view = render(center(0, true));
    await screen.findByRole("main", { name: "Map" });
    server.failWhen((method, path) => method === "GET" && path === "/api/work-map");
    view.rerender(center(1, true));
    await screen.findByText("The map could not be loaded.");
    server.failWhen(null);
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(screen.queryByText("The map could not be loaded.")).toBeNull());
  }, 15_000);
});
