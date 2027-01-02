import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { RoleSettings } from "./RoleSettings";
import { usePaySchedules } from "./pay-schedules-store";
import { stubBrowser, useRealApp } from "./test/app-fetch";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 10, 0));
  stubBrowser();
  server = useRealApp();
});
afterEach(() => {
  cleanup();
  server.close();
  vi.useRealTimers();
});

const json = (body: unknown) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const roles = async () => ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
const roleOf = async (id: string) => (await roles()).find((item) => item.id === id)!;

async function addJob(title: string): Promise<string> {
  const response = await fetch("/api/work-map/roles", { method: "POST", ...json({ kind: "job", title, organization: "Penn Medicine", startDate: "2023-01-09", isCurrent: true }) });
  return ((await response.json()) as { role: { id: string } }).role.id;
}
async function addSchedule(body: Record<string, unknown>): Promise<string> {
  const response = await fetch("/api/pay-schedules", { method: "POST", ...json(body) });
  return ((await response.json()) as { schedule: { id: string } }).schedule.id;
}
const setPay = (id: string, compensation: Record<string, unknown>) => fetch(`/api/work-map/roles/${id}/pay`, { method: "PUT", ...json({ compensation }) });
const BIWEEKLY = { name: "Penn biweekly", kind: "biweekly", periodStart: "2026-12-06" };

/** A job's settings at its Pay panel, reloading the job after each save as the job page does. */
function Harness({ roleId, panel = "pay", onReload, onLoaded }: { roleId: string; panel?: "pay" | "pay-history"; onReload?: () => void; onLoaded?: (role: WorkMapRole) => void }) {
  const [role, setRole] = useState<WorkMapRole | null>(null);
  const load = () => {
    onReload?.();
    void roleOf(roleId).then((loaded) => {
      setRole(loaded);
      onLoaded?.(loaded);
    });
  };
  useEffect(load, [roleId]);
  return role ? <RoleSettings role={role} panel={panel} onClose={() => {}} onSaved={load} /> : null;
}

async function openPay(roleId: string, panel?: "pay" | "pay-history", onReload?: () => void) {
  render(<Harness roleId={roleId} panel={panel} onReload={onReload} />);
  // The first dialog of a run can take a while to open when other test files run beside it.
  return within(await screen.findByRole("dialog", {}, { timeout: 5000 }));
}

async function pick(dialog: ReturnType<typeof within>, label: string, option: string) {
  const user = userEvent.setup();
  await user.click(dialog.getByRole("combobox", { name: label }));
  await user.click(await screen.findByRole("option", { name: option }));
}

describe("A job's pay schedule in its pay settings", () => {
  it("picks a schedule from a list of None, the schedules and New pay schedule…, and says when it next pays", async () => {
    const nurse = await addJob("Registered Nurse");
    await addSchedule(BIWEEKLY);
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    await user.click(await dialog.findByRole("combobox", { name: "Pay schedule" }));
    expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual(["None", "Penn biweekly", "＋ New pay schedule…"]);
    await user.click(screen.getByRole("option", { name: "Penn biweekly" }));
    expect(dialog.getByText("Every two weeks · next payday Thu, Dec 24")).toBeTruthy();
    expect(dialog.getByText("Every two weeks · from the pay schedule")).toBeTruthy();
    expect(dialog.queryByRole("combobox", { name: "How often you were paid" })).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(nurse)).details.compensation).toMatchObject({ payScheduleId: expect.any(String), frequency: "biweekly" }));
  });

  it("adds a schedule with only the fields its kind needs and a preview of the next paydays, then picks it", async () => {
    const nurse = await addJob("Registered Nurse");
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    await pick(dialog, "Pay schedule", "＋ New pay schedule…");
    const box = within(dialog.getByRole("group", { name: "New pay schedule" }));
    await user.type(box.getByRole("textbox", { name: "Name" }), "Penn biweekly");

    await pick(box as never, "How often", "Twice a month");
    expect(box.getByRole("spinbutton", { name: "First day" })).toBeTruthy();
    expect(box.getByRole("spinbutton", { name: "Second day" })).toBeTruthy();
    expect(box.queryByLabelText("Period start")).toBeNull();
    await pick(box as never, "How often", "Every N days");
    expect(box.getByRole("spinbutton", { name: "Every" })).toBeTruthy();
    expect(box.getByLabelText("Period start")).toBeTruthy();

    await pick(box as never, "How often", "Every two weeks");
    expect(box.queryByRole("spinbutton", { name: "Every" })).toBeNull();
    fireEvent.change(box.getByLabelText("Period start"), { target: { value: "2026-12-06" } });
    expect(box.getByRole("combobox", { name: "If payday is a weekend" })).toBeTruthy();
    expect(box.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Dec 6 – Dec 19 · paid Thu, Dec 24",
      "Dec 20 – Jan 2 · paid Thu, Jan 7",
      "Jan 3 – Jan 16 · paid Thu, Jan 21",
    ]);

    await user.click(box.getByRole("button", { name: "Save schedule" }));
    await waitFor(() => expect(dialog.queryByRole("group", { name: "New pay schedule" })).toBeNull());
    expect(dialog.getByRole("combobox", { name: "Pay schedule" }).textContent).toContain("Penn biweekly");
    const listed = (await (await fetch("/api/pay-schedules")).json()) as { schedules: Array<{ name: string; paydayAfter: number }> };
    expect(listed.schedules).toEqual([expect.objectContaining({ name: "Penn biweekly", paydayAfter: 5 })]);
  });

  it("says a name is already used, beside the name", async () => {
    const nurse = await addJob("Registered Nurse");
    await addSchedule(BIWEEKLY);
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    await pick(dialog, "Pay schedule", "＋ New pay schedule…");
    const box = within(dialog.getByRole("group", { name: "New pay schedule" }));
    await user.type(box.getByRole("textbox", { name: "Name" }), "penn biweekly");
    fireEvent.change(box.getByLabelText("Period start"), { target: { value: "2026-12-06" } });
    await user.click(box.getByRole("button", { name: "Save schedule" }));
    expect(await box.findByText("You already have a pay schedule called Penn biweekly.")).toBeTruthy();
  });

  it("changes the picked schedule with the same fields, filled in", async () => {
    const nurse = await addJob("Registered Nurse");
    const id = await addSchedule(BIWEEKLY);
    await setPay(nurse, { amount: 24.5, payType: "hourly", payScheduleId: id });
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    await user.click(await dialog.findByRole("button", { name: "Edit" }));
    const box = within(dialog.getByRole("group", { name: "Change Penn biweekly" }));
    const name = box.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(name.value).toBe("Penn biweekly");
    expect((box.getByLabelText("Period start") as HTMLInputElement).value).toBe("2026-12-06");
    await user.clear(name);
    await user.type(name, "Penn every two weeks");
    await pick(box as never, "How often", "Monthly");
    await user.click(box.getByRole("button", { name: "Save schedule" }));
    await waitFor(() => expect(dialog.getByText("Monthly · next payday Tue, Jan 5")).toBeTruthy());
    expect(dialog.getByRole("combobox", { name: "Pay schedule" }).textContent).toContain("Penn every two weeks");
    await waitFor(async () => expect((await roleOf(nurse)).details.compensation.frequency).toBe("monthly"));
  });

  it("asks before removing a schedule, names the jobs using it, and then shows None", async () => {
    const nurse = await addJob("Registered Nurse");
    const clerk = await addJob("Unit Clerk");
    const id = await addSchedule(BIWEEKLY);
    await setPay(nurse, { amount: 24.5, payType: "hourly", payScheduleId: id });
    await setPay(clerk, { amount: 19, payType: "hourly", payScheduleId: id });
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    await user.click(await dialog.findByRole("button", { name: "Remove" }));
    const ask = within(dialog.getByRole("group", { name: "Remove Penn biweekly?" }));
    expect(ask.getByText("Used by 2 jobs: Registered Nurse, Unit Clerk. They'll keep paying every two weeks, with no dates.")).toBeTruthy();
    await user.click(ask.getByRole("button", { name: "Keep it" }));
    expect(dialog.queryByRole("group", { name: "Remove Penn biweekly?" })).toBeNull();

    await user.click(dialog.getByRole("button", { name: "Remove" }));
    await user.click(within(dialog.getByRole("group", { name: "Remove Penn biweekly?" })).getByRole("button", { name: "Remove schedule" }));
    await waitFor(() => expect(dialog.getByRole("combobox", { name: "Pay schedule" }).textContent).toContain("None"));
    expect((await roleOf(clerk)).details.compensation).toMatchObject({ payScheduleId: null, frequency: "biweekly" });
  });
});

describe("After the review", () => {
  it("removing a schedule leaves the job paid as the schedule paid, as the question said", async () => {
    const nurse = await addJob("Registered Nurse");
    await addSchedule(BIWEEKLY);
    await setPay(nurse, { amount: 24.5, payType: "hourly", frequency: "monthly" });
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    await pick(dialog, "Pay schedule", "Penn biweekly");
    await user.click(dialog.getByRole("button", { name: "Remove" }));
    await user.click(within(dialog.getByRole("group", { name: "Remove Penn biweekly?" })).getByRole("button", { name: "Remove schedule" }));
    await waitFor(() => expect(dialog.getByRole("combobox", { name: "How often you were paid" }).textContent).toContain("Every two weeks"));
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(nurse)).details.compensation).toMatchObject({ payScheduleId: null, frequency: "biweekly" }));
  });

  it("reloads the job when a schedule is removed, so closing settings without saving leaves nothing stale", async () => {
    const nurse = await addJob("Registered Nurse");
    const id = await addSchedule(BIWEEKLY);
    await setPay(nurse, { amount: 24.5, payType: "hourly", payScheduleId: id });
    const reloads = vi.fn();
    const loaded: WorkMapRole[] = [];
    render(<Harness roleId={nurse} onReload={reloads} onLoaded={(role) => loaded.push(role)} />);
    const dialog = within(await screen.findByRole("dialog"));
    const user = userEvent.setup();
    await user.click(await dialog.findByRole("button", { name: "Remove" }));
    const before = reloads.mock.calls.length;
    await user.click(within(dialog.getByRole("group", { name: "Remove Penn biweekly?" })).getByRole("button", { name: "Remove schedule" }));
    await waitFor(() => expect(reloads.mock.calls.length).toBeGreaterThan(before));
    // The job the page holds now has no schedule, not just one more load.
    await waitFor(() => expect(loaded.at(-1)!.details.compensation.payScheduleId).toBeNull());
  });

  it("says so when a schedule can't be removed, and lets you try again", async () => {
    const nurse = await addJob("Registered Nurse");
    const id = await addSchedule(BIWEEKLY);
    await setPay(nurse, { amount: 24.5, payType: "hourly", payScheduleId: id });
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    const real = globalThis.fetch;
    const offline = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => (init?.method === "DELETE" ? Promise.reject(new TypeError("offline")) : real(input, init)));
    await user.click(await dialog.findByRole("button", { name: "Remove" }));
    const ask = within(dialog.getByRole("group", { name: "Remove Penn biweekly?" }));
    await user.click(ask.getByRole("button", { name: "Remove schedule" }));
    expect(await ask.findByText("The pay schedule could not be removed. Try again.")).toBeTruthy();
    expect((ask.getByRole("button", { name: "Remove schedule" }) as HTMLButtonElement).disabled).toBe(false);
    offline.mockRestore();
  });
});

describe("Removing a schedule the job has only just picked", () => {
  it("counts this job as using it, though its settings aren't saved yet", async () => {
    const nurse = await addJob("Registered Nurse");
    await addSchedule(BIWEEKLY);
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    await pick(dialog, "Pay schedule", "Penn biweekly");
    await user.click(dialog.getByRole("button", { name: "Remove" }));
    const ask = within(dialog.getByRole("group", { name: "Remove Penn biweekly?" }));
    expect(ask.getByText("Used by 1 job: Registered Nurse. It'll keep paying every two weeks, with no dates.")).toBeTruthy();
  });
});

describe("Dating a changed rate by day", () => {
  it("asks which day a changed rate starts, today unless moved, and saves that day", async () => {
    const nurse = await addJob("Registered Nurse");
    await setPay(nurse, { amount: 24.5, payType: "hourly", period: "hourly" });
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    expect(dialog.queryByLabelText("Starting on")).toBeNull();
    const rate = await dialog.findByRole("spinbutton", { name: "Rate" });
    await user.clear(rate);
    await user.type(rate, "26");
    await user.tab();
    const day = dialog.getByLabelText("Starting on") as HTMLInputElement;
    expect(day.value).toBe("2026-12-19");
    fireEvent.change(day, { target: { value: "2027-01-04" } });
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () =>
      expect((await roleOf(nurse)).details.payHistory.map(({ date, kind, amount }) => ({ date, kind, amount }))).toEqual([
        { date: "2023-01-09", kind: "adjustment", amount: 24.5 },
        { date: "2027-01-04", kind: "raise", amount: 26 },
      ]),
    );
  });

  it("asks nothing for a first rate", async () => {
    const nurse = await addJob("Registered Nurse");
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    await user.type(await dialog.findByRole("spinbutton", { name: "Rate" }), "24.5");
    expect(dialog.queryByLabelText("Starting on")).toBeNull();
  });

  it("dates pay changes by day, showing an older month-only change from its 1st", async () => {
    const nurse = await addJob("Registered Nurse");
    await fetch(`/api/work-map/roles/${nurse}/pay`, { method: "PUT", ...json({ compensation: { amount: 26, payType: "hourly" }, payHistory: [{ date: "2024-03", kind: "raise", amount: 26 }] }) });
    const dialog = await openPay(nurse, "pay-history");
    const day = (await dialog.findByLabelText("Day")) as HTMLInputElement;
    expect(day.type).toBe("date");
    expect(day.value).toBe("2024-03-01");
  });
});

describe("Third review fixes for a job's pay schedule", () => {
  /** Holds requests that match until released; a held one answers as the app did when it was sent. */
  function hold(match: (method: string, path: string) => boolean) {
    const real = globalThis.fetch;
    const waiting: Array<() => void> = [];
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (!match(method, String(input))) return real(input, init);
      const answer = real(input, init);
      return new Promise<Response>((resolve) => waiting.push(() => resolve(answer)));
    }) as typeof fetch;
    return {
      release() {
        globalThis.fetch = real;
        waiting.splice(0).forEach((go) => go());
      },
    };
  }

  async function newSchedule(dialog: ReturnType<typeof within>, name: string) {
    const user = userEvent.setup();
    await pick(dialog, "Pay schedule", "＋ New pay schedule…");
    const box = within(dialog.getByRole("group", { name: "New pay schedule" }));
    await user.type(box.getByRole("textbox", { name: "Name" }), name);
    await pick(box as never, "How often", "Every two weeks");
    fireEvent.change(box.getByLabelText("Period start"), { target: { value: "2026-12-06" } });
    return box;
  }

  it("keeps a schedule added before the first list arrived", async () => {
    const nurse = await addJob("Registered Nurse");
    let first = true;
    const held = hold((method, path) => {
      const hit = first && method === "GET" && path.endsWith("/api/pay-schedules");
      if (hit) first = false;
      return hit;
    });
    const dialog = await openPay(nurse);
    const box = await newSchedule(dialog, "Penn biweekly");
    await userEvent.setup().click(box.getByRole("button", { name: "Save schedule" }));
    await waitFor(() => expect(dialog.queryByRole("group", { name: "New pay schedule" })).toBeNull());
    held.release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(dialog.getByRole("combobox", { name: "Pay schedule" }).textContent).toContain("Penn biweekly");
  });

  it("shows an added schedule, and drops a removed one, even when the list can't reload", async () => {
    const nurse = await addJob("Registered Nurse");
    const dialog = await openPay(nurse);
    await dialog.findByRole("combobox", { name: "Pay schedule" });
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/pay-schedules"));
    const user = userEvent.setup();
    const box = await newSchedule(dialog, "Penn biweekly");
    await user.click(box.getByRole("button", { name: "Save schedule" }));
    await waitFor(() => expect(dialog.getByRole("combobox", { name: "Pay schedule" }).textContent).toContain("Penn biweekly"));
    await user.click(dialog.getByRole("button", { name: "Remove" }));
    await user.click(within(dialog.getByRole("group", { name: "Remove Penn biweekly?" })).getByRole("button", { name: "Remove schedule" }));
    await user.click(await dialog.findByRole("combobox", { name: "Pay schedule" }));
    expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual(["None", "＋ New pay schedule…"]);
  });

  it("locks the schedule's fields and the job's Save while the schedule saves, then saves the job on it", async () => {
    const nurse = await addJob("Registered Nurse");
    await setPay(nurse, { amount: 24.5, payType: "hourly" });
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    // A changed rate, so the job has something to save.
    const rate = await dialog.findByLabelText("Rate");
    await user.clear(rate);
    await user.type(rate, "25");
    await user.tab();
    const saveJob = () => dialog.getByRole("button", { name: "Save" }).getAttribute("aria-disabled");
    expect(saveJob()).not.toBe("true");
    const box = await newSchedule(dialog, "Penn biweekly");
    const held = hold((method, path) => method === "POST" && path.endsWith("/api/pay-schedules"));
    await user.click(box.getByRole("button", { name: "Save schedule" }));
    expect((box.getByRole("textbox", { name: "Name" }).closest("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(saveJob()).toBe("true");
    held.release();
    await waitFor(() => expect(dialog.queryByRole("group", { name: "New pay schedule" })).toBeNull());
    expect(saveJob()).not.toBe("true");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(nurse)).details.compensation).toMatchObject({ payScheduleId: expect.any(String), amount: 25 }));
  });

  it("leaves no frequency when a picked Every N days schedule is removed", async () => {
    const nurse = await addJob("Registered Nurse");
    await addSchedule({ name: "Every ten", kind: "every-n-days", periodStart: "2026-01-01", everyDays: 10 });
    await setPay(nurse, { amount: 24.5, payType: "hourly", frequency: "monthly" });
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    await pick(dialog, "Pay schedule", "Every ten");
    await user.click(dialog.getByRole("button", { name: "Remove" }));
    await user.click(within(dialog.getByRole("group", { name: "Remove Every ten?" })).getByRole("button", { name: "Remove schedule" }));
    await waitFor(() => expect(dialog.getByRole("combobox", { name: "Pay schedule" }).textContent).toContain("None"));
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(nurse)).details.compensation).toMatchObject({ payScheduleId: null, frequency: "" }));
  });
});

describe("Fourth review fixes for a job's pay schedule", () => {
  /** Holds each matching request, answering as the app did when it was sent, until that one is let go. */
  function holdEach(match: (method: string, path: string) => boolean) {
    const real = globalThis.fetch;
    const waiting: Array<() => void> = [];
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (!match(init?.method ?? "GET", String(input))) return real(input, init);
      const answer = real(input, init);
      return new Promise<Response>((resolve) => waiting.push(() => resolve(answer)));
    }) as typeof fetch;
    return {
      count: () => waiting.length,
      let: (index: number) => waiting[index]!(),
      done: () => {
        globalThis.fetch = real;
      },
    };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

  async function startNewSchedule(dialog: ReturnType<typeof within>, name: string) {
    const user = userEvent.setup();
    await pick(dialog, "Pay schedule", "＋ New pay schedule…");
    const box = within(dialog.getByRole("group", { name: "New pay schedule" }));
    await user.type(box.getByRole("textbox", { name: "Name" }), name);
    await pick(box as never, "How often", "Every two weeks");
    fireEvent.change(box.getByLabelText("Period start"), { target: { value: "2026-12-06" } });
    await user.click(box.getByRole("button", { name: "Save schedule" }));
  }

  async function changedRate(dialog: ReturnType<typeof within>) {
    const user = userEvent.setup();
    const rate = await dialog.findByLabelText("Rate");
    await user.clear(rate);
    await user.type(rate, "25");
    await user.tab();
  }

  it("keeps the job's Save locked until every schedule save has finished", async () => {
    const nurse = await addJob("Registered Nurse");
    await setPay(nurse, { amount: 24.5, payType: "hourly" });
    let reloads = 0;
    const dialog = await openPay(nurse, "pay", () => (reloads += 1));
    await changedRate(dialog);
    const held = holdEach((method, path) => method === "POST" && path.endsWith("/api/pay-schedules"));
    const user = userEvent.setup();
    await startNewSchedule(dialog, "First");
    const sections = within(dialog.getAllByRole("navigation", { name: "Role settings sections" })[0]!);
    await user.click(sections.getByRole("button", { name: "Benefits" }));
    await user.click(sections.getByRole("button", { name: "Pay" }));
    await startNewSchedule(dialog, "Second");
    expect(held.count()).toBe(2);
    const before = reloads;
    held.let(0);
    // The first save is over once it has asked the job page to reload, which it does just before it lets go of Save.
    await waitFor(() => expect(reloads).toBe(before + 1));
    expect(dialog.getByRole("button", { name: "Save" }).getAttribute("aria-disabled")).toBe("true");
    held.let(1);
    held.done();
    await waitFor(() => expect(dialog.getByRole("button", { name: "Save" }).getAttribute("aria-disabled")).not.toBe("true"));
  });

  it("leaves the job on the schedule picked while a new one was saving", async () => {
    const nurse = await addJob("Registered Nurse");
    await setPay(nurse, { amount: 24.5, payType: "hourly" });
    const dialog = await openPay(nurse);
    await changedRate(dialog);
    const held = holdEach((method, path) => method === "POST" && path.endsWith("/api/pay-schedules"));
    await startNewSchedule(dialog, "Penn biweekly");
    await pick(dialog, "Pay schedule", "None");
    held.let(0);
    held.done();
    await settle();
    expect(dialog.getByRole("combobox", { name: "Pay schedule" }).textContent).toContain("None");
    await waitFor(() => expect(dialog.getByRole("button", { name: "Save" }).getAttribute("aria-disabled")).not.toBe("true"));
    await userEvent.setup().click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(nurse)).details.compensation).toMatchObject({ amount: 25, payScheduleId: null }));
  });

  it("shows the newest of two saves of a schedule, whichever answers last", async () => {
    const id = await addSchedule(BIWEEKLY);
    const { result } = renderHook(() => usePaySchedules());
    await waitFor(() => expect(result.current.schedules.map((item) => item.name)).toEqual(["Penn biweekly"]));
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/pay-schedules"));
    const held = holdEach((method) => method === "PUT");
    const older = result.current.save({ ...result.current.schedules[0]!, name: "Older" }, id);
    const newer = result.current.save({ ...result.current.schedules[0]!, name: "Newer" }, id);
    await waitFor(() => expect(held.count()).toBe(2));
    held.let(1);
    await act(() => newer);
    held.let(0);
    held.done();
    await act(() => older);
    expect(result.current.schedules.map((item) => item.name)).toEqual(["Newer"]);
  });

  it("doesn't say no job uses a schedule when it couldn't load which jobs do", async () => {
    const nurse = await addJob("Registered Nurse");
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/pay-schedules"));
    const dialog = await openPay(nurse);
    await startNewSchedule(dialog, "Penn biweekly");
    await waitFor(() => expect(dialog.getByRole("combobox", { name: "Pay schedule" }).textContent).toContain("Penn biweekly"));
    await userEvent.setup().click(dialog.getByRole("button", { name: "Remove" }));
    const ask = within(dialog.getByRole("group", { name: "Remove Penn biweekly?" }));
    expect(ask.queryByText("No job uses it.")).toBeNull();
    expect(ask.getByText(/^Used by this job\. Docier couldn't check which other jobs use it\./)).toBeTruthy();
  });
});

describe("Fifth review fixes for a job's pay schedule", () => {
  /** Holds each matching request before it reaches the app, sending it only once it is let go. */
  function holdUnsent(match: (method: string, path: string) => boolean) {
    const real = globalThis.fetch;
    const waiting: Array<() => void> = [];
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      if (!match(init?.method ?? "GET", String(input))) return real(input, init);
      return new Promise<Response>((resolve) => waiting.push(() => resolve(real(input, init))));
    }) as typeof fetch;
    return {
      count: () => waiting.length,
      let: (index: number) => waiting[index]!(),
      done: () => {
        globalThis.fetch = real;
      },
    };
  }
  const options = async (dialog: ReturnType<typeof within>) => {
    const user = userEvent.setup();
    await user.click(dialog.getByRole("combobox", { name: "Pay schedule" }));
    const names = (await screen.findAllByRole("option")).map((option) => option.textContent);
    await user.keyboard("{Escape}");
    return names;
  };

  it("keeps a schedule's saved change when a newer save of another schedule fails", async () => {
    const first = await addSchedule(BIWEEKLY);
    const second = await addSchedule({ ...BIWEEKLY, name: "Second" });
    const { result } = renderHook(() => usePaySchedules());
    await waitFor(() => expect(result.current.schedules).toHaveLength(2));
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/pay-schedules"));
    const held = holdUnsent((method, path) => method === "PUT" && path.endsWith(first));
    const renamed = result.current.save({ ...result.current.schedules.find((item) => item.id === first)!, name: "Renamed" }, first);
    await waitFor(() => expect(held.count()).toBe(1));
    const failed = await act(() => result.current.save({ ...result.current.schedules.find((item) => item.id === second)!, name: "" }, second));
    expect(failed.ok).toBe(false);
    held.let(0);
    held.done();
    await act(() => renamed);
    expect(result.current.schedules.map((item) => item.name)).toEqual(["Renamed", "Second"]);
  });

  it("keeps both of two saves of different schedules, whichever answers last", async () => {
    const first = await addSchedule(BIWEEKLY);
    const second = await addSchedule({ ...BIWEEKLY, name: "Second" });
    const { result } = renderHook(() => usePaySchedules());
    await waitFor(() => expect(result.current.schedules).toHaveLength(2));
    server.failWhen((method, path) => method === "GET" && path.endsWith("/api/pay-schedules"));
    const held = holdUnsent((method, path) => method === "PUT" && path.endsWith(first));
    const renamed = result.current.save({ ...result.current.schedules.find((item) => item.id === first)!, name: "Renamed" }, first);
    await waitFor(() => expect(held.count()).toBe(1));
    await act(() => result.current.save({ ...result.current.schedules.find((item) => item.id === second)!, name: "Also renamed" }, second));
    held.let(0);
    held.done();
    await act(() => renamed);
    expect(result.current.schedules.map((item) => item.name)).toEqual(["Also renamed", "Renamed"]);
  });

  it("shows a schedule saved while Pay was closed and opened again", async () => {
    const nurse = await addJob("Registered Nurse");
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    const held = holdUnsent((method, path) => method === "POST" && path.endsWith("/api/pay-schedules"));
    await pick(dialog, "Pay schedule", "＋ New pay schedule…");
    const box = within(dialog.getByRole("group", { name: "New pay schedule" }));
    await user.type(box.getByRole("textbox", { name: "Name" }), "Penn biweekly");
    fireEvent.change(box.getByLabelText("Period start"), { target: { value: "2026-12-06" } });
    await user.click(box.getByRole("button", { name: "Save schedule" }));
    const sections = within(dialog.getAllByRole("navigation", { name: "Role settings sections" })[0]!);
    // Basics is outside Pay & benefits, so leaving for it closes the pay schedules altogether.
    await user.click(sections.getByRole("button", { name: "Basics" }));
    await user.click(sections.getByRole("button", { name: "Pay" }));
    await waitFor(() => expect(dialog.getByRole("combobox", { name: "Pay schedule" })).toBeTruthy());
    await new Promise((resolve) => setTimeout(resolve, 50));
    held.let(0);
    held.done();
    await waitFor(async () => expect(await options(dialog)).toEqual(["None", "Penn biweekly", "＋ New pay schedule…"]));
  });

  it("leaves the job on a schedule picked while another was being removed", async () => {
    const nurse = await addJob("Registered Nurse");
    const monthly = await addSchedule({ name: "Monthly", kind: "monthly", monthDays: [1] });
    await addSchedule(BIWEEKLY);
    await setPay(nurse, { amount: 24.5, payType: "hourly", payScheduleId: monthly, frequency: "monthly" });
    const dialog = await openPay(nurse);
    const user = userEvent.setup();
    await waitFor(() => expect(dialog.getByRole("combobox", { name: "Pay schedule" }).textContent).toContain("Monthly"));
    const held = holdUnsent((method) => method === "DELETE");
    await user.click(dialog.getByRole("button", { name: "Remove" }));
    await user.click(within(dialog.getByRole("group", { name: "Remove Monthly?" })).getByRole("button", { name: "Remove schedule" }));
    await waitFor(() => expect(held.count()).toBe(1));
    await pick(dialog, "Pay schedule", "Penn biweekly");
    held.let(0);
    held.done();
    await waitFor(async () => expect(await options(dialog)).toEqual(["None", "Penn biweekly", "＋ New pay schedule…"]));
    expect(dialog.getByRole("combobox", { name: "Pay schedule" }).textContent).toContain("Penn biweekly");
    await waitFor(() => expect(dialog.getByRole("button", { name: "Save" }).getAttribute("aria-disabled")).not.toBe("true"));
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await roleOf(nurse)).details.compensation).toMatchObject({ payScheduleId: expect.any(String), frequency: "biweekly" }));
  });
});
