import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { ActivityCard } from "./ActivityCard";
import { stubBrowser, useRealApp } from "./test/app-fetch";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  server.close();
});

const NOW = new Date(2026, 11, 16, 12);

async function twoJobs() {
  const giants = await server.addRole("Giants Direct");
  const sharp = await server.addRole("Sharp Packaging");
  await fetch(`/api/work-map/roles/${sharp}/details`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ notes: [{ id: "n1", date: "2026-12-15", title: "Asked about days", detail: "", isPublic: false }] }),
  });
  const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
  return { giants, sharp, roles };
}

describe("the Activity card", () => {
  it("lists every job's records under the day they happened, each naming its job", async () => {
    const { roles } = await twoJobs();
    render(<ActivityCard roles={roles} now={NOW} onOpen={() => {}} />);
    const yesterday = screen.getByRole("group", { name: "Yesterday" });
    expect(within(yesterday).getByRole("button", { name: /Note · Sharp Packaging.*Asked about days/ })).toBeTruthy();
  });

  it("opens the job and the entry a row is about, from its reading pane", async () => {
    const { sharp, roles } = await twoJobs();
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(<ActivityCard roles={roles} now={NOW} onOpen={onOpen} />);
    await user.click(screen.getByRole("button", { name: /Asked about days/ }));
    await user.click(screen.getByRole("button", { name: "Open Sharp Packaging" }));
    expect(onOpen).toHaveBeenCalledWith(sharp, { history: "n1" });
  });

  it("shows the kinds picked, and narrows to one job", async () => {
    const { roles } = await twoJobs();
    const user = userEvent.setup();
    render(<ActivityCard roles={roles} now={NOW} onOpen={() => {}} />);
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /^Milestones/ }));
    expect(screen.queryByRole("button", { name: /Asked about days/ })).toBeNull();
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Notes/ }));
    expect(screen.getByRole("button", { name: /Asked about days/ })).toBeTruthy();
    await user.click(screen.getByRole("menuitemradio", { name: /^Giants Direct/ }));
    expect(screen.getByText("Nothing matches.")).toBeTruthy();
  });

  it("shows a current job's next shift under Now, and opens its shifts", async () => {
    const created = await fetch("/api/work-map/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "job", title: "Technician", organization: "Sharp Packaging", startDate: "2023-01-01", isCurrent: true }),
    });
    const sharp = ((await created.json()) as { role: { id: string } }).role.id;
    await fetch(`/api/roles/${sharp}/shifts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ day: "2026-12-17", start: "19:00", end: "07:00", name: "Night", note: "" }),
    });
    const onOpen = vi.fn();
    const user = userEvent.setup();
    const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    render(<ActivityCard roles={roles} now={NOW} onOpen={onOpen} />);
    const now = await screen.findByRole("group", { name: "Now" });
    const row = await within(now).findByRole("button", { name: /Next shift · Sharp Packaging.*Night, tomorrow 19:00–07:00/ });
    await user.click(row);
    await user.click(screen.getByRole("button", { name: "Open Sharp Packaging" }));
    expect(onOpen).toHaveBeenCalledWith(sharp, { settings: "shifts" });
  });
});
