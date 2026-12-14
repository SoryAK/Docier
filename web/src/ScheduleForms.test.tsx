import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScheduleCard } from "./ScheduleCard";
import { send } from "./test/career-page";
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

const TODAY = new Date(2026, 11, 14);

async function seedPlan() {
  await send("POST", "/api/plans", {
    title: "Job search plan",
    horizon: "90 days",
    tasks: [
      { title: "Follow up with Jefferson", dueOn: "2026-12-14" },
      { title: "Send thank-you notes", dueOn: "2026-12-18" },
    ],
  });
}

function card() {
  return <ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />;
}

async function plans() {
  const response = await send("GET", "/api/career-management");
  return ((await response.json()) as { plans: Array<{ title: string; tasks: Array<{ title: string; due_on: string | null; status: string }> }> }).plans;
}

describe("Task form on the Schedule card", () => {
  it("adds a task from the card", async () => {
    await seedPlan();
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    await within(region).findByText("Follow up with Jefferson");
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Add to schedule" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Title/), "Call Mercy HR");
    await user.type(within(dialog).getByLabelText("Due date"), "2026-12-16");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await within(region).findByText("Call Mercy HR");
    const heading = within(region).getByText("Wed 16");
    expect(heading.compareDocumentPosition(within(region).getByText("Call Mercy HR")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("adds a task to a new plan", async () => {
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    await within(region).findByText("Nothing scheduled. Add a task with a due date.");
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Add to schedule" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Plan title"), "Job search");
    await user.type(within(dialog).getByLabelText(/^Title/), "Call Mercy HR");
    await user.type(within(dialog).getByLabelText("Due date"), "2026-12-16");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const all = await plans();
    expect(all.length).toBe(1);
    expect(all[0]!.title).toBe("Job search");
    expect(all[0]!.tasks.map((t) => t.title)).toEqual(["Call Mercy HR"]);
  });

  it("refuses a new plan without a title", async () => {
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    await within(region).findByText("Nothing scheduled. Add a task with a due date.");
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Add to schedule" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Title/), "Call Mercy HR");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await within(dialog).findByText("Give the new plan a title.");
    expect(within(dialog).getByRole("alert")).toBeTruthy();
    expect((await plans()).length).toBe(0);
  });

  it("changes a task and marks it done", async () => {
    await seedPlan();
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Follow up with Jefferson/ }));
    const dialog = await screen.findByRole("dialog");
    const title = within(dialog).getByLabelText(/^Title/);
    await user.clear(title);
    await user.type(title, "Follow up with Jefferson HR");
    await user.click(within(dialog).getByRole("checkbox", { name: "Done" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(within(region).queryByText("Follow up with Jefferson")).toBeNull());
    expect(within(region).queryByText("Follow up with Jefferson HR")).toBeNull();
    await user.click(within(region).getByRole("button", { name: "Monday, December 14, 1 item" }));
    expect(within(region).getByText("Follow up with Jefferson HR")).toBeTruthy();
    const task = (await plans())[0]!.tasks.find((t) => t.title === "Follow up with Jefferson HR");
    expect(task?.status).toBe("done");
  });

  it("retries into the plan it already made", async () => {
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    await within(region).findByText("Nothing scheduled. Add a task with a due date.");
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Add to schedule" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Plan title"), "Job search");
    await user.type(within(dialog).getByLabelText(/^Title/), "Call Mercy HR");
    server.failWhen((method, path) => method === "POST" && /\/api\/plans\/[^/]+\/tasks$/.test(path));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await within(dialog).findByText("Could not save that task.");
    server.failWhen(null);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const all = await plans();
    expect(all.length).toBe(1);
    expect(all[0]!.tasks.map((t) => t.title)).toEqual(["Call Mercy HR"]);
  });

  it("saves once when Save is pressed twice", async () => {
    await seedPlan();
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    await within(region).findByText("Follow up with Jefferson");
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Add to schedule" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Title/), "Call Mercy HR");
    const save = within(dialog).getByRole("button", { name: "Save" });
    await user.dblClick(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const made = (await plans())[0]!.tasks.filter((t) => t.title === "Call Mercy HR");
    expect(made.length).toBe(1);
  });

  it("removes a task", async () => {
    await seedPlan();
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Follow up with Jefferson/ }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    const alert = await screen.findByRole("alertdialog");
    expect(within(alert).getByText('Remove the task "Follow up with Jefferson"?')).toBeTruthy();
    await user.click(within(alert).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(within(region).queryByText("Follow up with Jefferson")).toBeNull());
    expect((await plans())[0]!.tasks.map((t) => t.title)).toEqual(["Send thank-you notes"]);
  });
});
