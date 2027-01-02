import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { CareerHistoryCard, RoleDraftDialog } from "./CareerHistoryCard";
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

const roles = async () => ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;

describe("Career History's add form", () => {
  it("adds a role with the group you give it", async () => {
    const user = userEvent.setup();
    const saved = vi.fn();
    render(<RoleDraftDialog kind="job" onClose={() => {}} onSaved={saved} />);
    await user.type(await screen.findByLabelText("Title"), "Caregiver");
    await user.type(screen.getByRole("combobox", { name: "Group" }), "Care");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect((await roles()).find((role) => role.title === "Caregiver")?.careerGroup).toBe("Care");
  });
});

describe("removing a job that has events on Schedule", () => {
  async function jobWithEvents(count: number) {
    const made = (await (
      await fetch("/api/work-map/roles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "job", title: "Technician", organization: "Giants Direct", startDate: "2022-03-01", isCurrent: true }),
      })
    ).json()) as { role: { id: string } };
    for (let i = 0; i < count; i++) {
      await fetch("/api/schedule-events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: `Training ${i + 1}`, first: "2026-12-21", last: "2026-12-22", allDay: true, roleId: made.role.id }),
      });
    }
    return made.role.id;
  }
  const events = async () => ((await (await fetch("/api/schedule-events")).json()) as { events: Array<{ title: string; role_id: string | null }> }).events;

  async function askToRemove(roleId: string) {
    const user = userEvent.setup();
    render(<CareerHistoryCard selectedRoleIds={[roleId]} onBack={() => {}} onImport={() => {}} onAsk={() => {}} />);
    const actions = await screen.findByRole("toolbar", { name: "Career history actions" });
    await user.click(within(actions).getByRole("button", { name: "Remove" }));
    return { user, confirm: await screen.findByRole("group", { name: "Confirm remove" }) };
  }

  it("keeps its events, without the job, unless asked", async () => {
    const roleId = await jobWithEvents(2);
    const { user, confirm } = await askToRemove(roleId);
    const box = await within(confirm).findByRole("checkbox", { name: "Also remove its 2 events from Schedule" });
    expect((box as HTMLInputElement).checked).toBe(false);
    await user.click(within(confirm).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect((await roles()).length).toBe(0));
    expect((await events()).map((e) => e.role_id)).toEqual([null, null]);
  });

  it("removes its events too when ticked", async () => {
    const roleId = await jobWithEvents(1);
    const { user, confirm } = await askToRemove(roleId);
    await user.click(await within(confirm).findByRole("checkbox", { name: "Also remove its event from Schedule" }));
    await user.click(within(confirm).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect((await roles()).length).toBe(0));
    expect(await events()).toEqual([]);
  });

  it("says when its events could not be checked, and asks again once they can", async () => {
    const roleId = await jobWithEvents(1);
    const realFetch = globalThis.fetch;
    let failing = true;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (failing && String(input).endsWith("/api/schedule-events") && (init?.method ?? "GET") === "GET") return new Response("{}", { status: 500 });
      return realFetch(input, init);
    }) as typeof fetch;
    try {
      const { user, confirm } = await askToRemove(roleId);
      expect(await within(confirm).findByText(/Schedule couldn.t be checked for its events/)).toBeTruthy();
      expect(within(confirm).queryByRole("checkbox")).toBeNull();
      failing = false;
      await user.click(within(confirm).getByRole("button", { name: "Check again" }));
      const box = await within(confirm).findByRole("checkbox", { name: "Also remove its event from Schedule" });
      expect((box as HTMLInputElement).checked).toBe(false);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("does not ask about events when the job has none", async () => {
    const roleId = await jobWithEvents(0);
    const { confirm } = await askToRemove(roleId);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(within(confirm).queryByRole("checkbox")).toBeNull();
  });
});
