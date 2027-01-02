import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { RoleSettings } from "./RoleSettings";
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

const roleOf = async (id: string) =>
  ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles.find((item) => item.id === id)!;

/** The settings for one role, kept open, reloading the role after each save as the role page does. */
function Harness({ roleId, panel }: { roleId: string; panel: "about" | "basics" }) {
  const [role, setRole] = useState<WorkMapRole | null>(null);
  const load = () => void roleOf(roleId).then(setRole);
  useEffect(load, [roleId]);
  return role ? <RoleSettings role={role} panel={panel} onClose={() => {}} onSaved={load} /> : null;
}

describe("a role's settings", () => {
  it("a part that saved before another failed counts as saved, so changing it back saves again", async () => {
    const roleId = await server.addRole("Giants Direct");
    await fetch(`/api/work-map/roles/${roleId}/details`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ summary: "Old" }) });
    const user = userEvent.setup();
    render(<Harness roleId={roleId} panel="about" />);
    // Wait for the open dialog, not just its fields: a field in a dialog that hasn't opened yet can't take focus.
    const summary = within(await screen.findByRole("dialog")).getByLabelText("Summary");
    await user.clear(summary);
    await user.type(summary, "New");
    // The links part fails after the summary saved.
    await user.click(screen.getByRole("button", { name: /Basics/ }));
    await user.type(screen.getByLabelText(/Website/), "giantdirect.com");
    server.failWhen((method, path) => method === "PUT" && path.endsWith("/links"));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(roleId)).details.summary).toBe("New"));

    server.failWhen(null);
    await user.click(screen.getByRole("button", { name: /About/ }));
    await user.clear(screen.getByLabelText("Summary"));
    await user.type(screen.getByLabelText("Summary"), "Old");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(roleId)).details.summary).toBe("Old"));
  });

  it("says so when the end comes before the start", async () => {
    const created = await fetch("/api/work-map/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "job", title: "Porter", organization: "City Hospital", startDate: "2019-03", endDate: "2020-01" }),
    });
    const roleId = ((await created.json()) as { role: { id: string } }).role.id;
    const user = userEvent.setup();
    render(<Harness roleId={roleId} panel="basics" />);
    const ended = within(await screen.findByRole("dialog")).getByLabelText("Ended");
    await user.clear(ended);
    await user.type(ended, "2018-01");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The end can't be before the start.")).toBeTruthy();
    expect((await roleOf(roleId)).endDate).toBe("2020-01");
  });

  it("adds, changes and clears a role's group", async () => {
    const roleId = await server.addRole("Giants Direct");
    const user = userEvent.setup();
    // A save closes the settings; each change opens them again, as the role page does.
    const open = async () => {
      cleanup();
      render(<Harness roleId={roleId} panel="basics" />);
      return within(await screen.findByRole("dialog")).getByRole("combobox", { name: "Group" }) as HTMLInputElement;
    };
    await user.type(await open(), "Technical");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(roleId)).careerGroup).toBe("Technical"));

    let group = await open();
    expect(group.value).toBe("Technical");
    await user.clear(group);
    await user.type(group, "Care");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(roleId)).careerGroup).toBe("Care"));

    group = await open();
    expect(group.value).toBe("Care");
    await user.clear(group);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(roleId)).careerGroup).toBe(""));
  });

  it("shows when a role was confirmed current and asks again", async () => {
    const roleId = await server.addRole("Giants Direct");
    await fetch(`/api/work-map/roles/${roleId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ isCurrent: true }) });
    await fetch(`/api/work-map/roles/${roleId}/current-confirmed`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: "2026-12-14" }) });
    const user = userEvent.setup();
    render(<Harness roleId={roleId} panel="basics" />);
    await screen.findByRole("dialog");
    expect(await screen.findByText("Confirmed current on 14 Dec 2026")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Ask again" }));
    await waitFor(() => expect(screen.queryByText(/Confirmed current on/)).toBeNull());
    expect((await roleOf(roleId)).currentConfirmedAt).toBeNull();
  });

  it("doesn't show the line for a role never confirmed", async () => {
    const roleId = await server.addRole("Giants Direct");
    render(<Harness roleId={roleId} panel="basics" />);
    await screen.findByRole("dialog");
    expect(screen.queryByText(/Confirmed current on/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Ask again" })).toBeNull();
  });
});

describe("Review fixes for pay in a role's settings", () => {
  const putPay = (roleId: string, body: unknown) =>
    fetch(`/api/work-map/roles/${roleId}/pay`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  /** The settings kept open on one panel, reloading the role after each save. */
  function PayHarness({ roleId, panel }: { roleId: string; panel: "pay" | "pay-history" }) {
    const [role, setRole] = useState<WorkMapRole | null>(null);
    const load = () => void roleOf(roleId).then(setRole);
    useEffect(load, [roleId]);
    return role ? <RoleSettings role={role} panel={panel} onClose={() => {}} onSaved={load} /> : null;
  }

  it("keeps the change the server logged when another part fails and pay is saved again", async () => {
    const roleId = await server.addRole("Giants Direct");
    await putPay(roleId, { compensation: { amount: 20, payType: "hourly", period: "hourly" } });
    const user = userEvent.setup();
    render(<PayHarness roleId={roleId} panel="pay" />);
    const rate = within(await screen.findByRole("dialog")).getByLabelText("Rate");
    await user.clear(rate);
    await user.type(rate, "25");
    await user.click(screen.getByRole("button", { name: /^Schedule/ }));
    await user.type(screen.getByLabelText("Schedule notes"), "Every other weekend");
    server.failWhen((method, path) => method === "PUT" && path.endsWith("/work-setup"));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(roleId)).details.compensation.amount).toBe(25));

    server.failWhen(null);
    await user.click(screen.getByRole("button", { name: /^Benefits/ }));
    await user.type(screen.getByLabelText("Benefit notes"), "401k match");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(roleId)).details.benefitNotes).toBe("401k match"));
    expect((await roleOf(roleId)).details.payHistory.map(({ amount }) => amount)).toContain(25);
  });

  it("shows a change dated by day, and one dated by month from its 1st", async () => {
    const roleId = await server.addRole("Giants Direct");
    await putPay(roleId, {
      compensation: { amount: 25, payType: "hourly", period: "hourly" },
      payHistory: [
        { date: "2023-01", kind: "adjustment", amount: 20, note: "Starting rate" },
        { date: "2026-12-21", kind: "raise", amount: 25, note: "" },
      ],
    });
    render(<PayHarness roleId={roleId} panel="pay-history" />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByDisplayValue("2026-12-21")).toBeTruthy();
    expect(within(dialog).getByDisplayValue("2023-01-01")).toBeTruthy();
  });
});

describe("Third review fixes for pay in a role's settings", () => {
  it("locks pay while it saves, so nothing typed then is lost or sent stale", async () => {
    const roleId = await server.addRole("Giants Direct");
    await fetch(`/api/work-map/roles/${roleId}/pay`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ compensation: { amount: 20, payType: "hourly", period: "hourly" } }) });
    // Hold the next pay save until the occupant has typed something else.
    const real = globalThis.fetch;
    let release = () => {};
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PUT" && String(input).endsWith("/pay")) return new Promise<Response>((resolve) => (release = () => resolve(real(input, init))));
      return real(input, init);
    }) as typeof fetch;
    function Open() {
      const [role, setRole] = useState<WorkMapRole | null>(null);
      const load = () => void roleOf(roleId).then(setRole);
      useEffect(load, []);
      return role ? <RoleSettings role={role} panel="pay" onClose={() => {}} onSaved={load} /> : null;
    }
    const user = userEvent.setup();
    render(<Open />);
    const rate = within(await screen.findByRole("dialog")).getByLabelText("Rate");
    await user.clear(rate);
    await user.type(rate, "25");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("button", { name: /^Benefits/ }));
    const notes = screen.getByLabelText("Benefit notes") as HTMLTextAreaElement;
    await user.type(notes, "401k match");
    expect(notes.value).toBe("");
    expect(screen.getByLabelText("Benefit notes").closest("fieldset")?.disabled).toBe(true);
    globalThis.fetch = real;
    release();
    await waitFor(async () => expect((await roleOf(roleId)).details.compensation.amount).toBe(25));
    await waitFor(() => expect(screen.getByLabelText("Benefit notes").closest("fieldset")?.disabled).toBe(false));
    await user.type(screen.getByLabelText("Benefit notes"), "401k match");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(roleId)).details.benefitNotes).toBe("401k match"));
    expect((await roleOf(roleId)).details.payHistory.map(({ amount }) => amount)).toContain(25);
  });
});
