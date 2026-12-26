import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CareerFile } from "@core/career-file";
import { localDay } from "@core/home-schedule";
import { Home } from "./Home";
import { ScheduleCard } from "./ScheduleCard";
import { TimeFormatProvider } from "./time-format";
import { send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { chooseView, scheduleFirstLoaded, editFromCard, addKind } from "./test/schedule-view";
import { fakeCanvas } from "./test/canvas";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
});
afterEach(() => {
  cleanup();
  server.close();
});

const TODAY = new Date(2026, 11, 14);
const NAMED = [
  { name: "Night", start: "19:00", end: "07:00" },
  { name: "Day", start: "07:00", end: "19:00" },
];

type StoredShift = { id: string; day: string; start: string; end: string; name: string; series_id: string | null };

async function seedRole(isCurrent = true): Promise<string> {
  const added = await send("POST", "/api/work-map/roles", {
    kind: "job",
    title: "Nurse",
    organization: "Penn Medicine",
    startDate: "2022-03-01",
    isCurrent,
  });
  const role = ((await added.json()) as { role: { id: string } }).role.id;
  await send("PUT", `/api/work-map/roles/${role}/work-setup`, { shifts: NAMED });
  return role;
}

async function addShifts(role: string, body: Record<string, unknown>) {
  await send("POST", `/api/roles/${role}/shifts`, { start: "19:00", end: "07:00", name: "Night", note: "", ...body });
}

async function stored(): Promise<StoredShift[]> {
  return ((await (await send("GET", "/api/shifts")).json()) as { shifts: StoredShift[] }).shifts;
}

/** The first role's shift types, by name. */
async function typeNames(): Promise<string[]> {
  const body = (await (await send("GET", "/api/shifts")).json()) as { roles: Array<{ namedShifts: Array<{ name: string }> }> };
  return body.roles[0]!.namedShifts.map((type) => type.name);
}

async function showCard() {
  render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
  const region = await screen.findByRole("region", { name: "Schedule" });
  await within(region).findByRole("heading", { name: "Schedule" });
  return region;
}

async function openNewShift(region: HTMLElement) {
  const user = userEvent.setup();
  await scheduleFirstLoaded(region);
  await addKind(user, region, "Shift");
  const dialog = await screen.findByRole("dialog");
  return { user, dialog };
}

async function choose(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, field: string, option: string) {
  await user.click(within(dialog).getByRole("combobox", { name: field }));
  await user.click(await screen.findByRole("option", { name: option }));
}

function setValue(dialog: HTMLElement, label: string, value: string) {
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
}

function valueOf(dialog: HTMLElement, label: string): string {
  return (within(dialog).getByLabelText(label) as HTMLInputElement).value;
}

/** Picks a weekly repeat that ends on a date. */
async function repeatUntil(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, until: string) {
  await choose(user, dialog, "Repeat", "Every week");
  await choose(user, dialog, "Ends", "On a date");
  setValue(dialog, "Until", until);
}

const nightRows = (region: HTMLElement) => within(region).queryAllByRole("button", { name: /^Night, Penn Medicine, / });

describe("Shift form on the Schedule card", () => {
  it("says when a shift is saved, so Activity can show it", async () => {
    await seedRole();
    const onShiftsChanged = vi.fn();
    render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} onShiftsChanged={onShiftsChanged} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    setValue(dialog, "Date", "2026-12-15");
    expect(onShiftsChanged).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onShiftsChanged).toHaveBeenCalledTimes(1));
  });

  it("writes shift times in 12-hour time when that is the setting", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    await send("PUT", "/api/home-settings", { timeFormat: "12h" });
    render(
      <TimeFormatProvider>
        <ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />
      </TimeFormatProvider>,
    );
    const region = await screen.findByRole("region", { name: "Schedule" });
    const row = await within(region).findByRole("button", { name: "Night, Penn Medicine, 7 PM–7 AM" });
    expect(row.textContent).toContain("7 PM–7 AM");
    expect(within(region).getByText(/Next: Night, tomorrow 7 PM–7 AM/)).toBeTruthy();
  });

  it("adds a shift from a named shift", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    expect(within(dialog).getByText("New shift")).toBeTruthy();
    expect(within(dialog).getByRole("combobox", { name: "Role" }).textContent).toContain("Nurse · Penn Medicine");
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    expect(valueOf(dialog, "Start")).toBe("19:00");
    expect(valueOf(dialog, "End")).toBe("07:00");
    expect(within(dialog).getByText("Ends the next day")).toBeTruthy();
    setValue(dialog, "Date", "2026-12-15");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const row = await within(region).findByRole("button", { name: "Night, Penn Medicine, 19:00–07:00" });
    expect(row.textContent).toContain("19:00–07:00");
    expect(row.textContent).toContain("Night");
  });

  it("says it adds 1 shift when the repeat ends within the week", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    setValue(dialog, "Date", "2026-12-15");
    await repeatUntil(user, dialog, "2026-12-20");
    expect(within(dialog).getByText("Adds 1 shift")).toBeTruthy();
  });

  it("gives the shift row the shift class", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    setValue(dialog, "Date", "2026-12-15");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const row = await within(region).findByRole("button", { name: "Night, Penn Medicine, 19:00–07:00" });
    expect(row.classList.contains("is-shift")).toBe(true);
  });

  it("repeats weekly", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    setValue(dialog, "Date", "2026-12-15");
    await repeatUntil(user, dialog, "2026-12-29");
    expect(within(dialog).getByText("Adds 3 shifts")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(nightRows(region).length).toBe(3));
    expect((await stored()).map((s) => s.day)).toEqual(["2026-12-15", "2026-12-22", "2026-12-29"]);
  });

  it("a new shift happens once until you pick a repeat", async () => {
    await seedRole();
    const region = await showCard();
    const { dialog } = await openNewShift(region);
    expect(within(dialog).getByRole("combobox", { name: "Repeat" }).textContent).toContain("Doesn't repeat");
    expect(within(dialog).queryByRole("combobox", { name: "Ends" })).toBeNull();
    expect(within(dialog).queryByLabelText("Until")).toBeNull();
  });

  it("repeats every week with no end date", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    setValue(dialog, "Date", "2026-12-15");
    await choose(user, dialog, "Repeat", "Every week");
    expect(within(dialog).getByRole("combobox", { name: "Ends" }).textContent).toContain("No end date");
    expect(within(dialog).queryByLabelText("Until")).toBeNull();
    expect(within(dialog).getByText("Every week, kept a year ahead")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const days = (await stored()).map((s) => s.day);
    expect(days[0]).toBe("2026-12-15");
    expect(days.length).toBeGreaterThan(50);
  });

  it("a repeat that ends on a date asks for the date", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    setValue(dialog, "Date", "2026-12-15");
    await choose(user, dialog, "Repeat", "Every week");
    await choose(user, dialog, "Ends", "On a date");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Choose the last day it repeats.")).toBeTruthy();
    expect(await stored()).toEqual([]);
  });

  it("a new shift type that isn't kept is this shift only", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    expect(within(dialog).queryByLabelText("Name")).toBeNull();
    await choose(user, dialog, "Shift", "＋ New shift type…");
    const name = within(dialog).getByLabelText("Name");
    await user.type(name, "On call");
    await user.click(within(dialog).getByRole("checkbox", { name: "Keep it in Penn Medicine's shift types" }));
    setValue(dialog, "Date", "2026-12-16");
    setValue(dialog, "Start", "08:00");
    setValue(dialog, "End", "12:00");
    expect(within(dialog).queryByText("Ends the next day")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await within(region).findByRole("button", { name: "On call, Penn Medicine, 08:00–12:00" });
    expect(await typeNames()).toEqual(["Night", "Day"]);
  });

  it("refuses equal times", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    setValue(dialog, "Date", "2026-12-16");
    setValue(dialog, "Start", "07:00");
    setValue(dialog, "End", "07:00");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await within(dialog).findByText("Choose a start and an end time that differ.");
    expect(within(dialog).getByRole("alert")).toBeTruthy();
    expect((await stored()).length).toBe(0);
  });

  it("changes a shift with the fields it was added with", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15", note: "Charge" });
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: "Night, Penn Medicine, 19:00–07:00" }));
    await editFromCard(user);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Change shift")).toBeTruthy();
    expect(within(dialog).getByRole("combobox", { name: "Role" }).textContent).toContain("Nurse · Penn Medicine");
    expect(within(dialog).getByRole("combobox", { name: "Shift" }).textContent).toContain("Night · 19:00–07:00");
    expect(valueOf(dialog, "Date")).toBe("2026-12-15");
    expect(valueOf(dialog, "Start")).toBe("19:00");
    expect(valueOf(dialog, "End")).toBe("07:00");
    expect(valueOf(dialog, "Note")).toBe("Charge");
    expect(within(dialog).queryByRole("combobox", { name: "Repeat" })).toBeNull();
    setValue(dialog, "End", "08:00");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await within(region).findByRole("button", { name: "Night, Penn Medicine, 19:00–08:00" });
  });

  it("shows a renamed type's old name as its own choice, and keeps it", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    await send("PUT", `/api/work-map/roles/${role}/work-setup`, { shifts: [{ name: "Nights", start: "19:00", end: "07:00" }] });
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: "Night, Penn Medicine, 19:00–07:00" }));
    await editFromCard(user);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("combobox", { name: "Shift" }).textContent).toContain("Night");
    expect(within(dialog).getByRole("combobox", { name: "Shift" }).textContent).not.toContain("Nights");
    expect(within(dialog).queryByRole("button", { name: /^Change “/ })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await stored()).map((s) => s.name)).toEqual(["Night"]);
  });

  it("says removing the only week left of a repeat that never ends also ends the repeat, with one Remove", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15", repeatOpen: true });
    server.db.prepare("DELETE FROM role_shifts WHERE day <> '2026-12-15'").run();
    const region = await showCard();
    const user = userEvent.setup();
    await waitFor(() => expect(nightRows(region).length).toBe(1));
    await user.click(nightRows(region)[0]!);
    await editFromCard(user);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    const alert = await screen.findByRole("alertdialog");
    expect(within(alert).getByText("Remove the Night shift on Tue 15 Dec and end its weekly repeat?")).toBeTruthy();
    expect(within(alert).queryByRole("button", { name: "Just this shift" })).toBeNull();
    expect(within(alert).queryByRole("button", { name: "This and the later ones" })).toBeNull();
    await user.click(within(alert).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(nightRows(region).length).toBe(0));
    expect(await stored()).toEqual([]);
    expect(server.db.prepare("SELECT COUNT(*) AS n FROM role_shift_repeats").get()).toEqual({ n: 0 });
  });

  it("says on its card too that removing the only week left of a repeat that never ends also ends the repeat", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15", repeatOpen: true });
    server.db.prepare("DELETE FROM role_shifts WHERE day <> '2026-12-15'").run();
    const region = await showCard();
    const user = userEvent.setup();
    await waitFor(() => expect(nightRows(region).length).toBe(1));
    await user.click(nightRows(region)[0]!);
    expect(await screen.findByText("Weekly")).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Delete" }));
    const alert = await screen.findByRole("alertdialog");
    expect(within(alert).getByText(/and end its weekly repeat\?$/)).toBeTruthy();
    expect(within(alert).queryByRole("button", { name: "This and the later ones" })).toBeNull();
    await user.click(within(alert).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(nightRows(region).length).toBe(0));
    expect(server.db.prepare("SELECT COUNT(*) AS n FROM role_shift_repeats").get()).toEqual({ n: 0 });
  });

  it("removes one shift or the later ones", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15", repeatUntil: "2026-12-29" });
    const region = await showCard();
    const user = userEvent.setup();
    await waitFor(() => expect(nightRows(region).length).toBe(3));
    await user.click(nightRows(region)[1]!);
    await editFromCard(user);
    let dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    let alert = await screen.findByRole("alertdialog");
    expect(within(alert).getByText("Remove the Night shift on Tue 22 Dec?")).toBeTruthy();
    await user.click(within(alert).getByRole("button", { name: "Just this shift" }));
    await waitFor(() => expect(nightRows(region).length).toBe(2));
    expect((await stored()).map((s) => s.day)).toEqual(["2026-12-15", "2026-12-29"]);

    await addShifts(role, { day: "2026-12-16", repeatUntil: "2026-12-30", name: "Day", start: "07:00", end: "19:00" });
    await addShifts(role, { day: "2026-12-17", name: "", start: "08:00", end: "12:00" });
    cleanup();
    const again = await showCard();
    const dayRows = () => within(again).queryAllByRole("button", { name: /^Day, Penn Medicine, / });
    await waitFor(() => expect(dayRows().length).toBeGreaterThan(0));
    await user.click(dayRows()[0]!);
    await editFromCard(user);
    dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    alert = await screen.findByRole("alertdialog");
    expect(within(alert).getByText("Remove the Day shift on Wed 16 Dec?")).toBeTruthy();
    await user.click(within(alert).getByRole("button", { name: "This and the later ones" }));
    await waitFor(() => expect(dayRows().length).toBe(0));
    const left = await stored();
    expect(left.filter((s) => s.name === "Day").length).toBe(0);
    expect(left.filter((s) => s.name === "Night").length).toBe(2);

    await user.click(await within(again).findByRole("button", { name: "Shift, Penn Medicine, 08:00–12:00" }));
    await editFromCard(user);
    dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    alert = await screen.findByRole("alertdialog");
    expect(within(alert).getByText("Remove this shift?")).toBeTruthy();
    await user.click(within(alert).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(within(again).queryByRole("button", { name: "Shift, Penn Medicine, 08:00–12:00" })).toBeNull());
    expect((await stored()).length).toBe(2);
  }, 15_000);

  it("no current role", async () => {
    await seedRole(false);
    const region = await showCard();
    const { dialog } = await openNewShift(region);
    expect(within(dialog).getByText("Shifts belong to a role you're in now. Mark a role as current to add shifts.")).toBeTruthy();
    expect(within(dialog).getAllByRole("button", { name: "Close" }).length).toBeGreaterThan(0);
    expect(within(dialog).queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("saves once when Save is pressed twice", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    setValue(dialog, "Date", "2026-12-15");
    await user.dblClick(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await within(region).findByRole("button", { name: "Night, Penn Medicine, 19:00–07:00" });
    expect((await stored()).length).toBe(1);
  });
});

describe("Shift types from the shift form", () => {
  async function seedBareRole(title = "Nurse", organization = "Penn Medicine"): Promise<string> {
    const added = await send("POST", "/api/work-map/roles", { kind: "job", title, organization, startDate: "2022-03-01", isCurrent: true });
    return ((await added.json()) as { role: { id: string } }).role.id;
  }

  async function optionsOf(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, field: string) {
    await user.click(within(dialog).getByRole("combobox", { name: field }));
    const names = (await screen.findAllByRole("option")).map((option) => option.textContent ?? "");
    await user.keyboard("{Escape}");
    return names;
  }

  it("lists the job's types, then New shift type", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    expect(await optionsOf(user, dialog, "Shift")).toEqual(["Night · 19:00–07:00", "Day · 07:00–19:00", "＋ New shift type…"]);
  });

  it("keeps a new type in the job's shift types", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "＋ New shift type…");
    expect(within(dialog).getByRole("group", { name: "New shift type" })).toBeTruthy();
    const keep = within(dialog).getByRole("checkbox", { name: "Keep it in Penn Medicine's shift types" }) as HTMLInputElement;
    expect(keep.checked).toBe(true);
    await user.type(within(dialog).getByLabelText("Name"), "On call");
    setValue(dialog, "Date", "2026-12-16");
    setValue(dialog, "Start", "08:00");
    setValue(dialog, "End", "12:00");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await within(region).findByRole("button", { name: "On call, Penn Medicine, 08:00–12:00" });
    expect(await typeNames()).toEqual(["Night", "Day", "On call"]);
  });

  it("opens on the new-type box when the job has no types", async () => {
    await seedBareRole();
    const region = await showCard();
    const { dialog } = await openNewShift(region);
    expect(within(dialog).getByText("Penn Medicine has no shift types yet. Name this one, and it is there next time.")).toBeTruthy();
    expect((within(dialog).getByRole("checkbox", { name: "Keep it in Penn Medicine's shift types" }) as HTMLInputElement).checked).toBe(true);
    expect(within(dialog).queryByRole("button", { name: "Back to the list" })).toBeNull();
  });

  it("goes back to the list", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "＋ New shift type…");
    await user.click(within(dialog).getByRole("button", { name: "Back to the list" }));
    expect(within(dialog).queryByRole("group", { name: "New shift type" })).toBeNull();
    expect(within(dialog).getByRole("combobox", { name: "Shift" }).textContent).toContain("Night · 19:00–07:00");
  });

  it("changes the picked type with the same fields", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    await user.click(within(dialog).getByRole("button", { name: "Change “Night”" }));
    const box = within(dialog).getByRole("group", { name: "Change “Night”" });
    expect((within(box).getByLabelText("Name") as HTMLInputElement).value).toBe("Night");
    expect(within(box).getByText("Its times are the Start and End below.")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Save" }).getAttribute("aria-disabled")).toBe("true");
    await user.clear(within(box).getByLabelText("Name"));
    await user.type(within(box).getByLabelText("Name"), "Nights");
    setValue(dialog, "End", "08:00");
    await user.click(within(box).getByRole("button", { name: "Save type" }));
    await waitFor(() => expect(within(dialog).queryByRole("group", { name: "Change “Night”" })).toBeNull());
    expect(within(dialog).getByRole("combobox", { name: "Shift" }).textContent).toContain("Nights · 19:00–08:00");
    const types = ((await (await send("GET", "/api/shifts")).json()) as { roles: Array<{ namedShifts: Array<{ name: string; end: string }> }> }).roles[0]!.namedShifts;
    expect(types.map((t) => `${t.name} ${t.end}`)).toEqual(["Nights 08:00", "Day 19:00"]);
    expect(within(dialog).getByRole("button", { name: "Save" }).getAttribute("aria-disabled")).toBeNull();
  });

  it("removes the picked type, and says so", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Day · 07:00–19:00");
    await user.click(within(dialog).getByRole("button", { name: "Remove it" }));
    await within(dialog).findByText("Removed “Day” from Penn Medicine's shift types");
    expect(await typeNames()).toEqual(["Night"]);
    expect(await optionsOf(user, dialog, "Shift")).toEqual(["Night · 19:00–07:00", "＋ New shift type…"]);
  });

  it("refuses a kept name the job already has, and saves nothing", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "＋ New shift type…");
    await user.type(within(dialog).getByLabelText("Name"), "night");
    setValue(dialog, "Date", "2026-12-16");
    setValue(dialog, "Start", "20:00");
    setValue(dialog, "End", "06:00");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await within(dialog).findByText("Penn Medicine already has a “night” shift type.");
    expect(await typeNames()).toEqual(["Night", "Day"]);
    expect(await stored()).toEqual([]);
  });

  it("goes to the other job's list when the job changes", async () => {
    await seedRole();
    await seedBareRole("Tutor", "Learning Co");
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Role", "Nurse · Penn Medicine");
    await choose(user, dialog, "Shift", "＋ New shift type…");
    await choose(user, dialog, "Role", "Tutor · Learning Co");
    expect(within(dialog).getByText("Learning Co has no shift types yet. Name this one, and it is there next time.")).toBeTruthy();
    await choose(user, dialog, "Role", "Nurse · Penn Medicine");
    expect(within(dialog).queryByRole("group", { name: "New shift type" })).toBeNull();
    expect(within(dialog).getByRole("combobox", { name: "Shift" }).textContent).toContain("Night · 19:00–07:00");
  });

  it("keeps the keyboard in the form as the type box opens and closes", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    await user.click(within(dialog).getByRole("button", { name: "Change “Night”" }));
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByLabelText("Name")));
    await user.click(within(within(dialog).getByRole("group", { name: "Change “Night”" })).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Change “Night”" })));
    await choose(user, dialog, "Shift", "＋ New shift type…");
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByLabelText("Name")));
    await user.click(within(dialog).getByRole("button", { name: "Back to the list" }));
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("combobox", { name: "Shift" })));
  });

  it("still knows a removed type after Cancel and opening the form again", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Day · 07:00–19:00");
    await user.click(within(dialog).getByRole("button", { name: "Remove it" }));
    await within(dialog).findByText("Removed “Day” from Penn Medicine's shift types");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await addKind(user, region, "Shift");
    const again = await screen.findByRole("dialog");
    expect(await optionsOf(user, again, "Shift")).toEqual(["Night · 19:00–07:00", "＋ New shift type…"]);
  });

  it("picking a type closes the new-type box", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "＋ New shift type…");
    await choose(user, dialog, "Shift", "Day · 07:00–19:00");
    expect(within(dialog).queryByRole("group", { name: "New shift type" })).toBeNull();
    expect(within(dialog).getByRole("combobox", { name: "Shift" }).textContent).toContain("Day · 07:00–19:00");
    setValue(dialog, "Date", "2026-12-16");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await stored()).map((s) => s.name)).toEqual(["Day"]);
  });

  it("removing a changed shift's type leaves the shift as it was", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15", name: "Day", start: "07:00", end: "19:00" });
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: "Day, Penn Medicine, 07:00–19:00" }));
    await editFromCard(user);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove it" }));
    await within(dialog).findByText("Removed “Day” from Penn Medicine's shift types");
    expect(within(dialog).getByRole("combobox", { name: "Shift" }).textContent).toContain("Day · 07:00–19:00");
    expect(valueOf(dialog, "Start")).toBe("07:00");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await stored()).map((s) => `${s.name} ${s.start}`)).toEqual(["Day 07:00"]);
  });

  it("ticks Keep again for a job that opens on a new type", async () => {
    await seedRole();
    await seedBareRole("Tutor", "Learning Co");
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Role", "Nurse · Penn Medicine");
    await choose(user, dialog, "Shift", "＋ New shift type…");
    await user.click(within(dialog).getByRole("checkbox", { name: "Keep it in Penn Medicine's shift types" }));
    await choose(user, dialog, "Role", "Tutor · Learning Co");
    expect((within(dialog).getByRole("checkbox", { name: "Keep it in Learning Co's shift types" }) as HTMLInputElement).checked).toBe(true);
  });

  it("keeps the type when the shift itself can't be saved", async () => {
    await seedRole();
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "＋ New shift type…");
    await user.type(within(dialog).getByLabelText("Name"), "Late");
    setValue(dialog, "Start", "14:00");
    setValue(dialog, "End", "22:00");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await within(dialog).findByText("Choose a date.");
    expect(await typeNames()).toEqual(["Night", "Day", "Late"]);
    expect(within(dialog).getByRole("combobox", { name: "Shift" }).textContent).toContain("Late · 14:00–22:00");
  });
});

describe("Hours this week on the Schedule card", () => {
  it("adds up this week's shifts beside the title", async () => {
    const role = await seedRole();
    // Monday the 14th: this week runs Sunday the 13th to Saturday the 19th.
    await addShifts(role, { day: "2026-12-15" });
    await addShifts(role, { day: "2026-12-17", start: "07:00", end: "19:00", name: "Day" });
    await addShifts(role, { day: "2026-12-22" });
    const region = await showCard();
    expect(await within(region).findByText("24 h this week")).toBeTruthy();
  });

  it("says nothing when there are no shifts this week", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-22" });
    const region = await showCard();
    await within(region).findByText("Coming up");
    expect(within(region).queryByText(/this week$/)).toBeNull();
  });
});

describe("Filtering the Schedule card", () => {
  const KEY = "docier:schedule-filter";
  beforeEach(() => window.localStorage.removeItem(KEY));
  afterEach(() => window.localStorage.removeItem(KEY));

  async function shiftsAndTasks() {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    await send("POST", "/api/plans", {
      title: "Job search plan",
      horizon: "90 days",
      tasks: [{ title: "Send thank-you notes", dueOn: "2026-12-15" }],
    });
    return role;
  }

  async function openFilter(user: ReturnType<typeof userEvent.setup>, region: HTMLElement, name = "Filter") {
    await user.click(within(region).getByRole("button", { name }));
  }

  it("has a Filter in the header instead of a row of kinds", async () => {
    await shiftsAndTasks();
    const region = await showCard();
    await within(region).findByText("Send thank-you notes");
    expect(within(region).queryByRole("radiogroup", { name: "Show" })).toBeNull();
    expect(within(region).getByRole("button", { name: "Filter" })).toBeTruthy();
  });

  it("shows only the ticked kinds across the list, the month and a picked day, and counts them", async () => {
    await shiftsAndTasks();
    const region = await showCard();
    const user = userEvent.setup();
    await within(region).findByText("Send thank-you notes");
    await openFilter(user, region);
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /^Shifts/ }));
    await user.keyboard("{Escape}");
    expect(within(region).queryByText("Send thank-you notes")).toBeNull();
    expect(within(region).getAllByText("Night").length).toBeGreaterThan(0);
    expect(within(region).getByRole("button", { name: "Tuesday, December 15, 1 item" })).toBeTruthy();
    expect(within(region).getByRole("button", { name: "Filter, 1 on" })).toBeTruthy();
    await openFilter(user, region, "Filter, 1 on");
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /^Shifts/ }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Tasks/ }));
    await user.keyboard("{Escape}");
    expect(within(region).getByText("Send thank-you notes")).toBeTruthy();
    expect(within(region).queryByText("Night")).toBeNull();
    await user.click(within(region).getByRole("button", { name: "Tuesday, December 15, 1 item" }));
    expect(within(region).getByText("Send thank-you notes")).toBeTruthy();
    expect(within(region).queryByText("Night")).toBeNull();
  });

  it("shows one job's shifts and events", async () => {
    await shiftsAndTasks();
    const region = await showCard();
    const user = userEvent.setup();
    await within(region).findByText("Send thank-you notes");
    await openFilter(user, region);
    await user.click(await screen.findByRole("menuitemradio", { name: /^Nurse · Penn Medicine/ }));
    await user.keyboard("{Escape}");
    expect(within(region).queryByText("Send thank-you notes")).toBeNull();
    expect(within(region).getAllByText("Night").length).toBeGreaterThan(0);
    expect(within(region).getByRole("button", { name: "Filter, 1 on" })).toBeTruthy();
  });

  it("keeps the filter the next time Home opens", async () => {
    await shiftsAndTasks();
    const region = await showCard();
    const user = userEvent.setup();
    await within(region).findByText("Send thank-you notes");
    await openFilter(user, region);
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /^Shifts/ }));
    await user.keyboard("{Escape}");
    cleanup();
    const again = await showCard();
    await within(again).findByRole("button", { name: "Filter, 1 on" });
    expect(within(again).queryByText("Send thank-you notes")).toBeNull();
  });

  it("reads a filter kept before the Filter icon, and ignores a kind that isn't there", async () => {
    window.localStorage.setItem(KEY, "rest");
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    const region = await showCard();
    expect((await within(region).findAllByText("Night")).length).toBeGreaterThan(0);
    expect(within(region).getByRole("button", { name: "Filter" })).toBeTruthy();
  });
});

describe("Overlapping shifts on the Schedule card", () => {
  it("marks the day and both shifts, with when they overlap", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15", start: "07:00", end: "19:00", name: "Day" });
    await addShifts(role, { day: "2026-12-15", start: "15:00", end: "23:00", name: "Evening" });
    const region = await showCard();
    const cell = await within(region).findByRole("button", { name: "Tuesday, December 15, 2 items, shifts overlap" });
    expect(cell).toBeTruthy();
    const day = within(region).getByRole("button", { name: /^Day, Penn Medicine, 07:00–19:00/ });
    expect(day.getAttribute("aria-label")).toBe("Day, Penn Medicine, 07:00–19:00, overlaps Evening 15:00–19:00");
    expect(within(day).getByText("Overlaps Evening · Penn Medicine, 15:00–19:00")).toBeTruthy();
    expect(within(region).getByText("Overlaps Day · Penn Medicine, 15:00–19:00")).toBeTruthy();
  });

  it("marks a night shift running into the next morning on both days", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    await addShifts(role, { day: "2026-12-16", start: "06:00", end: "14:00", name: "Early" });
    const region = await showCard();
    expect(await within(region).findByRole("button", { name: "Tuesday, December 15, 1 item, shifts overlap" })).toBeTruthy();
    expect(within(region).getByRole("button", { name: "Wednesday, December 16, 1 item, shifts overlap" })).toBeTruthy();
    expect(within(region).getByText("Overlaps Early · Penn Medicine, 06:00–07:00")).toBeTruthy();
  });

  it("says nothing when shifts only meet", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    await addShifts(role, { day: "2026-12-16", start: "07:00", end: "19:00", name: "Day" });
    const region = await showCard();
    await within(region).findByRole("button", { name: "Tuesday, December 15, 1 item" });
    expect(within(region).queryByText(/^Overlaps/)).toBeNull();
  });
});

describe("The shift form warns about overlapping shifts", () => {
  it("says what a new shift would overlap, and still saves it", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Day · 07:00–19:00");
    setValue(dialog, "Date", "2026-12-16");
    expect(within(dialog).queryByText(/^Overlaps/)).toBeNull();
    setValue(dialog, "Start", "06:00");
    expect(within(dialog).getByText("Overlaps Night · Penn Medicine on Tue 15 Dec, 06:00–07:00")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await stored()).map((s) => s.day)).toEqual(["2026-12-15", "2026-12-16"]);
  });

  it("checks every week a new shift repeats", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-22", start: "07:00", end: "19:00", name: "Day" });
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    setValue(dialog, "Date", "2026-12-15");
    setValue(dialog, "Start", "18:00");
    expect(within(dialog).queryByText(/^Overlaps/)).toBeNull();
    await repeatUntil(user, dialog, "2026-12-29");
    expect(within(dialog).getByText("Overlaps Day · Penn Medicine on Tue 22 Dec, 18:00–19:00")).toBeTruthy();
  });

  it("doesn't warn a changed shift about itself", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: "Night, Penn Medicine, 19:00–07:00" }));
    await editFromCard(user);
    const dialog = await screen.findByRole("dialog", { name: "Change shift" });
    setValue(dialog, "Start", "18:00");
    expect(within(dialog).queryByText(/^Overlaps/)).toBeNull();
  });
});

describe("Removing the last shift of a repeat", () => {
  it("doesn't offer the later ones when there are none", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15", repeatUntil: "2026-12-29" });
    const region = await showCard();
    const user = userEvent.setup();
    await waitFor(() => expect(nightRows(region).length).toBe(3));
    await user.click(nightRows(region)[2]!);
    await editFromCard(user);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    const alert = await screen.findByRole("alertdialog");
    expect(within(alert).queryByRole("button", { name: "This and the later ones" })).toBeNull();
    expect(within(alert).queryByRole("button", { name: "Just this shift" })).toBeNull();
    await user.click(within(alert).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(nightRows(region).length).toBe(2));
    expect((await stored()).map((s) => s.day)).toEqual(["2026-12-15", "2026-12-22"]);
  });
});

describe("Schedule card when the window comes back", () => {
  it("keeps an open shift form when the window comes back, and reloads after", async () => {
    await seedRole();
    const canvas = fakeCanvas();
    await send("PUT", "/api/profile", { fullName: "Avery Tester" });
    const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Home>[0]["profile"] };
    const career = (await (await fetch("/api/history")).json()) as CareerFile;
    render(<Home profile={me.profile} career={career} careerError={null} onProfileSaved={() => {}} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    const { user, dialog } = await openNewShift(region);
    setValue(dialog, "Note", "Bring badge");
    const plan = (await (await send("POST", "/api/plans", { title: "Search", outcome: "", horizon: "90 days" })).json()) as { plan: { id: string } };
    await send("POST", `/api/plans/${plan.plan.id}/tasks`, { title: "Call the recruiter", dueOn: localDay(new Date()) });
    window.dispatchEvent(new Event("focus"));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(valueOf(dialog, "Note")).toBe("Bring badge");
    expect(within(region).queryByText("Call the recruiter")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await within(region).findByText("Call the recruiter");
    canvas.restore();
  });
});

describe("Schedule card when a reload fails", () => {
  it("keeps the schedule it already shows", async () => {
    const role = await seedRole();
    // Home reads the real clock, so the shift is on whatever today is.
    await addShifts(role, { day: localDay(new Date()) });
    const canvas = fakeCanvas();
    await send("PUT", "/api/profile", { fullName: "Avery Tester" });
    const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Home>[0]["profile"] };
    const career = (await (await fetch("/api/history")).json()) as CareerFile;
    render(<Home profile={me.profile} career={career} careerError={null} onProfileSaved={() => {}} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    await waitFor(() => expect(within(region).queryAllByText(/Night/).length).toBeGreaterThan(0));
    server.failWhen((_method, path) => path.startsWith("/api/shifts") || path.startsWith("/api/career-management"));
    window.dispatchEvent(new Event("focus"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(within(region).queryByText("Could not load your schedule.")).toBeNull();
    expect(within(region).queryAllByText(/Night/).length).toBeGreaterThan(0);
    canvas.restore();
  });
});

describe("the Next line", () => {
  async function showCardAt(now: Date) {
    render(<ScheduleCard today={now} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    await within(region).findByRole("heading", { name: "Schedule" });
    return region;
  }

  it("shows the next shift", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    const region = await showCardAt(new Date(2026, 11, 14, 15, 0));
    const next = await within(region).findByRole("button", { name: "Next: Night, tomorrow 19:00–07:00 · Penn Medicine · in 28 h" });
    fireEvent.click(next);
    // The next shift opens to read; Edit changes it.
    await editFromCard(userEvent.setup());
    expect(await screen.findByRole("dialog", { name: "Change shift" })).toBeTruthy();
  });

  it("shows Now during a shift", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    const region = await showCardAt(new Date(2026, 11, 15, 21, 0));
    expect(await within(region).findByRole("button", { name: "Now: Night until 07:00 · Penn Medicine" })).toBeTruthy();
  });

  it("hides it with no shift in 7 days", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-23" });
    const region = await showCardAt(new Date(2026, 11, 14, 15, 0));
    await waitFor(() => expect(within(region).queryByText(/Coming up/)).toBeTruthy());
    expect(within(region).queryByRole("button", { name: /^Next:/ })).toBeNull();
  });
});

describe("rest between shifts", () => {
  beforeEach(() => window.localStorage.removeItem("docier:schedule-view"));

  async function nightThenDay() {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    await addShifts(role, { day: "2026-12-16", start: "15:00", end: "23:00", name: "Day" });
    return role;
  }
  const dayRow = (region: HTMLElement) => within(region).findByRole("button", { name: /^Day, Penn Medicine, / });

  it("notes short rest under the later shift", async () => {
    await nightThenDay();
    const region = await showCard();
    const day = await dayRow(region);
    expect(day.textContent).toContain("8 h rest after Night");
    expect(day.getAttribute("aria-label")).toMatch(/, 8 h rest after Night$/);
    const night = await within(region).findByRole("button", { name: /^Night, Penn Medicine, / });
    expect(night.textContent).not.toContain("rest after");
  });

  it("shows nothing with minimum 0", async () => {
    await nightThenDay();
    await send("PUT", "/api/home-settings", { restMinimumHours: 0 });
    const region = await showCard();
    await dayRow(region);
    expect(region.textContent).not.toContain("rest after");
    await chooseView(region, "Week");
    await within(region).findByRole("group", { name: /^Wednesday, December 16/ });
    expect(region.textContent).not.toContain("rest after");
    expect(within(region).queryAllByRole("button").filter((b) => (b.getAttribute("aria-label") ?? "").includes("rest after"))).toHaveLength(0);
  });

  it("marks it in the week", async () => {
    await nightThenDay();
    const region = await showCard();
    await dayRow(region);
    await chooseView(region, "Week");
    const wed = await within(region).findByRole("group", { name: /^Wednesday, December 16/ });
    const bar = within(wed).getByRole("button", { name: /^Day, Penn Medicine, .*8 h rest after Night/ });
    expect(bar).toBeTruthy();
    expect(wed.querySelector(".sched-rest-mark")).not.toBeNull();
    const tue = within(region).getByRole("group", { name: /^Tuesday, December 15/ });
    expect(tue.querySelector(".sched-rest-mark")).toBeNull();
  });

  it("warns in the form about rest after the shift before, and still saves", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-15" });
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Day · 07:00–19:00");
    setValue(dialog, "Date", "2026-12-16");
    expect(within(dialog).getByText("No rest after Night on Tue 15 Dec, ends 07:00")).toBeTruthy();
    setValue(dialog, "Start", "15:00");
    setValue(dialog, "End", "23:00");
    expect(within(dialog).getByText("Only 8 h rest after Night on Tue 15 Dec, ends 07:00")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await stored()).map((s) => s.day)).toEqual(["2026-12-15", "2026-12-16"]);
  });

  it("warns in the form about rest before the shift after", async () => {
    const role = await seedRole();
    await addShifts(role, { day: "2026-12-16", start: "15:00", end: "23:00", name: "Day" });
    const region = await showCard();
    const { user, dialog } = await openNewShift(region);
    await choose(user, dialog, "Shift", "Night · 19:00–07:00");
    setValue(dialog, "Date", "2026-12-15");
    expect(within(dialog).getByText("Only 8 h rest before Day on Wed 16 Dec, starts 15:00")).toBeTruthy();
  });

  it("uses a new minimum after Settings saves it", async () => {
    const role = await seedRole();
    const night = new Date();
    night.setDate(night.getDate() + 1);
    const day = new Date();
    day.setDate(day.getDate() + 2);
    await addShifts(role, { day: localDay(night) });
    await addShifts(role, { day: localDay(day), start: "15:00", end: "23:00", name: "Day" });
    const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Home>[0]["profile"] };
    const career = (await (await fetch("/api/history")).json()) as CareerFile;
    render(<Home profile={me.profile} career={career} careerError={null} onProfileSaved={() => {}} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    expect((await dayRow(region)).textContent).toContain("8 h rest after Night");
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Settings" })[0]!);
    const settings = await screen.findByRole("dialog");
    await user.click(within(settings).getByRole("button", { name: /^Home/ }));
    const input = await within(settings).findByRole("spinbutton", { name: /Warn when rest between shifts is under/ });
    await waitFor(() => expect((input as HTMLInputElement).value).toBe("10"));
    await user.clear(input);
    await user.type(input, "6");
    await user.click(within(settings).getByRole("button", { name: "Save" }));
    await within(settings).findByText("Saved.");
    await user.click(within(settings).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Settings/ })).toBeNull());
    await waitFor(async () => expect((await dayRow(await screen.findByRole("region", { name: "Schedule" }))).textContent).not.toContain("rest after"));
  }, 15_000);
});

describe("The Schedule filter on an empty calendar", () => {
  it("is there, and says there is nothing to filter yet", async () => {
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: "Filter" }));
    const empty = await screen.findByRole("menuitem", { name: "Nothing on the calendar yet" });
    expect(empty.getAttribute("aria-disabled")).toBe("true");
  });
});
