import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScheduleCard } from "./ScheduleCard";
import { send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { chooseView, scheduleFirstLoaded } from "./test/schedule-view";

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

async function showCard(onOpenOpportunities = () => {}) {
  render(<ScheduleCard today={TODAY} canAddApplicationItems={true} onOpenOpportunities={onOpenOpportunities} />);
  const region = await screen.findByRole("region", { name: "Schedule" });
  await scheduleFirstLoaded(region);
  return region;
}

async function addEvent(body: Record<string, unknown>) {
  const response = await send("POST", "/api/schedule-events", { allDay: true, ...body });
  return ((await response.json()) as { event: { id: string } }).event.id;
}

async function stored() {
  return ((await (await send("GET", "/api/schedule-events")).json()) as { events: Array<Record<string, unknown>> }).events;
}

function setValue(scope: HTMLElement, label: string, value: string) {
  fireEvent.change(within(scope).getByLabelText(label), { target: { value } });
}

describe("adding to Schedule", () => {
  it("opens on Event, with Shift and Task beside it", async () => {
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Add to schedule" }));
    const dialog = await screen.findByRole("dialog", { name: "New event" });
    const tabs = within(dialog).getByRole("tablist", { name: "Kind" });
    expect(within(tabs).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Event", "Shift", "Task"]);
    expect(within(tabs).getByRole("tab", { name: "Event" }).getAttribute("aria-selected")).toBe("true");
    await user.click(within(tabs).getByRole("tab", { name: "Task" }));
    expect(await screen.findByRole("dialog", { name: "New task" })).toBeTruthy();
  });

  it("says when a title or a note is too long, and saves nothing cut short", async () => {
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Add to schedule" }));
    const dialog = await screen.findByRole("dialog", { name: "New event" });
    const title = within(dialog).getByLabelText(/^Title/);
    fireEvent.change(title, { target: { value: "T".repeat(201) } });
    setValue(dialog, "From", "2026-12-21");
    setValue(dialog, "To", "2026-12-21");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Keep the title to 200 characters.")).toBeTruthy();
    expect(within(dialog).getByText("201 of 200 characters")).toBeTruthy();
    fireEvent.change(title, { target: { value: "Training" } });
    setValue(dialog, "Notes", "N".repeat(2001));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Keep the notes to 2,000 characters.")).toBeTruthy();
    expect(await stored()).toEqual([]);
  });

  it("adds two weeks of training, and shows it once in Coming up", async () => {
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Add to schedule" }));
    const dialog = await screen.findByRole("dialog", { name: "New event" });
    await user.type(within(dialog).getByLabelText(/^Title/), "Training");
    setValue(dialog, "From", "2026-12-21");
    setValue(dialog, "To", "2027-01-01");
    expect(within(dialog).getByText("12 days · Mon, Dec 21 – Fri, Jan 1")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New event" })).toBeNull());
    expect(await stored()).toMatchObject([{ title: "Training", first: "2026-12-21", last: "2027-01-01", start: null, end: null }]);
    const rows = await within(region).findAllByRole("button", { name: /^Training, Event/ });
    expect(rows).toHaveLength(1);
    // The calendar counts it on each of its days in the month.
    expect(within(region).getByRole("button", { name: "Tuesday, December 22, 1 item" })).toBeTruthy();
  });

  it("refuses a last day before the first, and saves nothing", async () => {
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Add to schedule" }));
    const dialog = await screen.findByRole("dialog", { name: "New event" });
    await user.type(within(dialog).getByLabelText(/^Title/), "Visit");
    setValue(dialog, "From", "2026-12-21");
    setValue(dialog, "To", "2026-12-20");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("The last day comes before the first.")).toBeTruthy();
    expect(await stored()).toEqual([]);
  });

  it("adds on the picked day", async () => {
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Thursday, December 17" }));
    const list = within(region).getByRole("heading", { name: "Thursday, December 17" }).closest(".sched-list") as HTMLElement;
    await user.click(within(list).getByRole("button", { name: "Add on this day" }));
    const dialog = await screen.findByRole("dialog", { name: "New event" });
    expect((within(dialog).getByLabelText("From") as HTMLInputElement).value).toBe("2026-12-17");
    expect((within(dialog).getByLabelText("To") as HTMLInputElement).value).toBe("2026-12-17");
  });
});

describe("reading an item", () => {
  it("opens it to read, and Edit changes it with the fields that added it", async () => {
    await addEvent({ title: "Training", first: "2026-12-21", last: "2027-01-01", note: "Robotics certification" });
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Training, Event/ }));
    const card = await screen.findByRole("dialog", { name: "Training" });
    expect(card.textContent).toContain("Mon, Dec 21 – Fri, Jan 1");
    expect(card.textContent).toContain("12 days, all day");
    expect(card.textContent).toContain("Robotics certification");
    expect(within(card).queryByRole("textbox")).toBeNull();
    await user.click(within(card).getByRole("button", { name: "Edit" }));
    const form = await screen.findByRole("dialog", { name: "Edit event" });
    expect((within(form).getByLabelText(/^Title/) as HTMLInputElement).value).toBe("Training");
    expect(within(form).queryByRole("tablist")).toBeNull();
    await user.clear(within(form).getByLabelText(/^Title/));
    await user.type(within(form).getByLabelText(/^Title/), "Training week");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await stored()).toMatchObject([{ title: "Training week" }]));
  });

  it("says the event itself is gone when it was removed elsewhere while being changed", async () => {
    const id = await addEvent({ title: "Visit", first: "2026-12-26", last: "2026-12-28" });
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Visit, Event/ }));
    await user.click(within(await screen.findByRole("dialog", { name: "Visit" })).getByRole("button", { name: "Edit" }));
    const form = await screen.findByRole("dialog", { name: "Edit event" });
    await send("DELETE", `/api/schedule-events/${id}`);
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(await within(form).findByText("That event is no longer on Schedule.")).toBeTruthy();
  });

  it("goes back to reading when Edit is cancelled", async () => {
    await addEvent({ title: "Visit", first: "2026-12-26", last: "2026-12-28" });
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Visit, Event/ }));
    await user.click(within(await screen.findByRole("dialog", { name: "Visit" })).getByRole("button", { name: "Edit" }));
    const form = await screen.findByRole("dialog", { name: "Edit event" });
    await user.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("dialog", { name: "Visit" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Edit event" })).toBeNull();
  });

  it("closes on Escape and gives the keyboard back to the item", async () => {
    await addEvent({ title: "Visit", first: "2026-12-26", last: "2026-12-28" });
    const region = await showCard();
    const user = userEvent.setup();
    const row = await within(region).findByRole("button", { name: /^Visit, Event/ });
    await user.click(row);
    expect(await screen.findByRole("dialog", { name: "Visit" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Visit" })).toBeNull();
    expect(document.activeElement).toBe(row);
  });

  it("deletes an event after asking", async () => {
    await addEvent({ title: "Visit", first: "2026-12-26", last: "2026-12-28" });
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Visit, Event/ }));
    await user.click(within(await screen.findByRole("dialog", { name: "Visit" })).getByRole("button", { name: "Delete" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(await stored()).toEqual([]));
    await waitFor(() => expect(within(region).queryByRole("button", { name: /^Visit, Event/ })).toBeNull());
  });

  it("sends an interview to its application instead of changing it here", async () => {
    const opportunity = ((await (await send("POST", "/api/opportunities", { title: "Analyst", organization: "Waters Corp." })).json()) as { opportunity: { id: string } }).opportunity.id;
    const application = ((await (await send("POST", `/api/opportunities/${opportunity}/applications`, {})).json()) as { application: { id: string } }).application.id;
    await send("POST", `/api/applications/${application}/interviews`, { kind: "interview", scheduledAt: "2026-12-22T10:00", notes: "" });
    const open = vi.fn();
    const region = await showCard(open);
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Interview · Waters Corp\./ }));
    const card = await screen.findByRole("dialog", { name: "Interview · Waters Corp." });
    expect(within(card).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(card.textContent).toContain("Added and changed on its job application.");
    expect(document.activeElement).toBe(within(card).getByRole("button", { name: "Open Opportunities" }));
    await user.click(within(card).getByRole("button", { name: "Open Opportunities" }));
    expect(open).toHaveBeenCalled();
  });
});

async function seedInterview() {
  const opportunity = ((await (await send("POST", "/api/opportunities", { title: "Analyst", organization: "Waters Corp." })).json()) as { opportunity: { id: string } }).opportunity.id;
  const application = ((await (await send("POST", `/api/opportunities/${opportunity}/applications`, {})).json()) as { application: { id: string } }).application.id;
  await send("POST", `/api/applications/${application}/interviews`, { kind: "panel", scheduledAt: "2026-12-22T10:00", notes: "" });
}

describe("what the review found", () => {
  it("changes and removes a stored interview here while Opportunities is left out", async () => {
    await seedInterview();
    render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Interview · Waters Corp./ }));
    const card = await screen.findByRole("dialog", { name: "Interview · Waters Corp." });
    expect(within(card).queryByRole("button", { name: /^Open/ })).toBeNull();
    await user.click(within(card).getByRole("button", { name: "Edit" }));
    const form = await screen.findByRole("dialog", { name: "Edit interview" });
    await user.click(within(form).getByRole("button", { name: "Remove" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    await waitFor(async () => {
      const body = (await (await send("GET", "/api/career-management")).json()) as { interviews: unknown[] };
      expect(body.interviews).toEqual([]);
    });
  });

  it("the picker takes the keyboard in its Year box", async () => {
    const region = await showCard();
    await userEvent.setup().click(within(region).getByRole("button", { name: "December 2026" }));
    const picker = await screen.findByRole("dialog", { name: "Go to a month" });
    expect(document.activeElement).toBe(within(picker).getByLabelText("Year"));
  });

  it("after a save from Edit, the keyboard stays in Schedule", async () => {
    await addEvent({ title: "Visit", first: "2026-12-26", last: "2026-12-28" });
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Visit, Event/ }));
    await user.click(within(await screen.findByRole("dialog", { name: "Visit" })).getByRole("button", { name: "Edit" }));
    const form = await screen.findByRole("dialog", { name: "Edit event" });
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(region.contains(document.activeElement)).toBe(true));
  });

  it("after a delete from the card, the keyboard stays in Schedule", async () => {
    await addEvent({ title: "Visit", first: "2026-12-26", last: "2026-12-28" });
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Visit, Event/ }));
    await user.click(within(await screen.findByRole("dialog", { name: "Visit" })).getByRole("button", { name: "Delete" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(within(region).queryByRole("button", { name: /^Visit, Event/ })).toBeNull());
    await waitFor(() => expect(region.contains(document.activeElement)).toBe(true));
  });

  it("arrow keys walk Event, Shift and Task, keeping the keyboard on the tabs", async () => {
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Add to schedule" }));
    const first = await screen.findByRole("dialog", { name: "New event" });
    within(first).getByRole("tab", { name: "Event" }).focus();
    await user.keyboard("{ArrowRight}");
    await screen.findByRole("dialog", { name: "New shift" });
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Shift"));
    await user.keyboard("{ArrowRight}");
    await screen.findByRole("dialog", { name: "New task" });
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Task"));
  });

  it("closes the read card when its item is gone after a reload", async () => {
    const id = await addEvent({ title: "Visit", first: "2026-12-26", last: "2026-12-28" });
    const view = render(<ScheduleCard today={TODAY} canAddApplicationItems={true} onOpenOpportunities={() => {}} refreshKey={0} />);
    const region = await screen.findByRole("region", { name: "Schedule" });
    await userEvent.setup().click(await within(region).findByRole("button", { name: /^Visit, Event/ }));
    await screen.findByRole("dialog", { name: "Visit" });
    await send("DELETE", `/api/schedule-events/${id}`);
    view.rerender(<ScheduleCard today={TODAY} canAddApplicationItems={true} onOpenOpportunities={() => {}} refreshKey={1} />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Visit" })).toBeNull());
  });
});

describe("the period and Coming up", () => {
  it("goes straight to a month by its year and name", async () => {
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "December 2026" }));
    const picker = await screen.findByRole("dialog", { name: "Go to a month" });
    const year = within(picker).getByLabelText("Year");
    await user.clear(year);
    await user.type(year, "2031");
    await user.click(within(picker).getByRole("button", { name: "April" }));
    expect(screen.queryByRole("dialog", { name: "Go to a month" })).toBeNull();
    expect(within(region).getByRole("button", { name: "April 2031" })).toBeTruthy();
  });

  it("only goes to a year Schedule can show: 0099 is not 1999", async () => {
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "December 2026" }));
    const picker = await screen.findByRole("dialog", { name: "Go to a month" });
    const year = within(picker).getByLabelText("Year");
    await user.clear(year);
    await user.type(year, "0099");
    expect(year.getAttribute("aria-invalid")).toBe("true");
    expect((within(picker).getByRole("button", { name: "April" }) as HTMLButtonElement).disabled).toBe(true);
    await user.clear(year);
    await user.type(year, "1000");
    await user.click(within(picker).getByRole("button", { name: "Previous year" }));
    expect((year as HTMLInputElement).value).toBe("1000");
    await user.clear(year);
    await user.type(year, "9999");
    await user.click(within(picker).getByRole("button", { name: "Next year" }));
    expect((year as HTMLInputElement).value).toBe("9999");
  });

  it("goes straight to a year in Year view", async () => {
    const region = await showCard();
    await chooseView(region, "Year");
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "2026" }));
    const picker = await screen.findByRole("dialog", { name: "Go to a year" });
    await user.click(within(picker).getByRole("button", { name: "2029" }));
    expect(within(region).getByRole("button", { name: "2029" })).toBeTruthy();
    await chooseView(region, "Month");
  });

  it("lists everything ahead in a box that scrolls, with no Show all", async () => {
    for (let d = 15; d <= 24; d++) await addEvent({ title: `Thing ${d}`, first: `2026-12-${d}`, last: `2026-12-${d}` });
    const region = await showCard();
    expect(await within(region).findAllByRole("button", { name: /^Thing \d+, Event/ })).toHaveLength(10);
    expect(within(region).queryByRole("button", { name: /^Show all/ })).toBeNull();
    expect(region.querySelector(".sched-list-box")).toBeTruthy();
  });
});
