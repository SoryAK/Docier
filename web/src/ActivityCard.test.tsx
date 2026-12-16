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
    const yesterday = screen.getByRole("region", { name: "Yesterday" });
    expect(within(yesterday).getByRole("button", { name: /Note · Sharp Packaging.*Asked about days/ })).toBeTruthy();
  });

  it("opens the job and the entry a row is about", async () => {
    const { sharp, roles } = await twoJobs();
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(<ActivityCard roles={roles} now={NOW} onOpen={onOpen} />);
    await user.click(screen.getByRole("button", { name: /Asked about days/ }));
    expect(onOpen).toHaveBeenCalledWith(sharp, "n1");
  });

  it("shows one kind at a time, and narrows to one job", async () => {
    const { giants, roles } = await twoJobs();
    const user = userEvent.setup();
    render(<ActivityCard roles={roles} now={NOW} onOpen={() => {}} />);
    await user.click(screen.getByRole("radio", { name: "Milestones" }));
    expect(screen.queryByRole("button", { name: /Asked about days/ })).toBeNull();
    await user.click(screen.getByRole("radio", { name: "Notes" }));
    expect(screen.getByRole("button", { name: /Asked about days/ })).toBeTruthy();
    await user.selectOptions(screen.getByRole("combobox", { name: "Job" }), giants);
    expect(screen.getByText("Nothing matches.")).toBeTruthy();
  });
});
