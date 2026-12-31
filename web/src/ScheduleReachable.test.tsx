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
  window.localStorage.removeItem("docier:schedule-filter");
  window.localStorage.removeItem("docier:schedule-coming-up-folded");
});
afterEach(() => {
  cleanup();
  server.close();
});

const TODAY = new Date(2026, 11, 14);

async function seedOffer(decisionDueAt: string) {
  const made = (await (await send("POST", "/api/opportunities", { kind: "role", title: "Charge Nurse, nights", organization: "Mercy Hospital", fitSummary: "" })).json()) as {
    opportunity: { id: string };
  };
  const app = (await (await send("POST", `/api/opportunities/${made.opportunity.id}/applications`, { nextStep: "Wait" })).json()) as { application: { id: string } };
  await send("POST", `/api/applications/${app.application.id}/offers`, { summary: "Nights, $52/hr", decisionDueAt });
}

async function showCard() {
  render(<ScheduleCard today={TODAY} canAddApplicationItems={false} onOpenOpportunities={() => {}} />);
  return await screen.findByRole("region", { name: "Schedule" });
}

describe("Tasks and offers with no date on Schedule", () => {
  it("lists a task with no due date under No date, opens it, and gives it a date", async () => {
    await send("POST", "/api/plans", { title: "Job search plan", horizon: "90 days", tasks: [{ title: "Ask about the night differential", dueOn: "" }] });
    const region = await showCard();
    expect(await within(region).findByRole("heading", { name: "No date" })).toBeTruthy();
    const user = userEvent.setup();
    const row = within(region).getByRole("button", { name: "Ask about the night differential, Task · Job search plan, No date" });
    // The group's heading says No date; the narrow time cell stays empty rather than wrap.
    expect(row.querySelector(".sched-time")?.textContent).toBe("");
    await user.click(row);
    const card = within(await screen.findByRole("dialog", { name: "Ask about the night differential" }));
    expect(card.getByText("No due date")).toBeTruthy();
    await user.click(card.getByRole("button", { name: "Edit" }));
    const form = within(await screen.findByRole("dialog"));
    expect(form.getByText("Without a due date, it's listed under No date.")).toBeTruthy();
    await user.type(form.getByLabelText("Due date"), "2026-12-16");
    await user.click(form.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(region).queryByRole("heading", { name: "No date" })).toBeNull());
    expect(within(region).getByText("Wed 16")).toBeTruthy();
  });

  it("keeps a task with no date listed after it is marked done, so it can be reopened or removed", async () => {
    await send("POST", "/api/plans", { title: "Job search plan", horizon: "90 days", tasks: [{ title: "Ask about the night differential", dueOn: "" }] });
    const region = await showCard();
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Ask about the night differential/ }));
    await user.click(within(await screen.findByRole("dialog", { name: "Ask about the night differential" })).getByRole("button", { name: "Edit" }));
    const form = within(await screen.findByRole("dialog"));
    await user.click(form.getByRole("checkbox", { name: "Done" }));
    await user.click(form.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(region).getByRole("button", { name: /^Ask about the night differential/ }).className).toContain("is-done"));
    expect(within(region).getByRole("heading", { name: "No date" })).toBeTruthy();
  });

  it("lists an offer decision with no decide-by date while Opportunities is hidden", async () => {
    await seedOffer("");
    const region = await showCard();
    expect(await within(region).findByRole("heading", { name: "No date" })).toBeTruthy();
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: /^Offer decision · Mercy Hospital/ }));
    const card = within(await screen.findByRole("dialog", { name: "Offer decision · Mercy Hospital" }));
    expect(card.getByText("No decide-by date")).toBeTruthy();
    await user.click(card.getByRole("button", { name: "Edit" }));
    // Its edit form says where it is listed, as the task form does.
    expect(await screen.findByText("Without a decide-by date, it's listed under No date.")).toBeTruthy();
  });

  it("shows no No date group when everything has a date", async () => {
    await send("POST", "/api/plans", { title: "Job search plan", horizon: "90 days", tasks: [{ title: "Send references", dueOn: "2026-12-16" }] });
    const region = await showCard();
    await within(region).findByText("Send references");
    expect(within(region).queryByRole("heading", { name: "No date" })).toBeNull();
  });
});

describe("Filtering tasks with no date on Schedule", () => {
  it("offers Tasks in the Filter, with its count, when the only tasks have no date", async () => {
    await send("POST", "/api/plans", { title: "Job search plan", horizon: "90 days", tasks: [{ title: "Ask about the night differential", dueOn: "" }] });
    const region = await showCard();
    await within(region).findByRole("heading", { name: "No date" });
    const user = userEvent.setup();
    await user.click(within(region).getByRole("button", { name: "Filter" }));
    const tasks = await screen.findByRole("menuitemcheckbox", { name: /^Tasks/ });
    expect(tasks.querySelector(".sched-menu-count")?.textContent).toBe("1");
    await user.click(tasks);
    await user.keyboard("{Escape}");
    expect(within(region).getByRole("button", { name: "Filter, 1 on" })).toBeTruthy();
    expect(within(region).getByRole("button", { name: /^Ask about the night differential/ })).toBeTruthy();
  });
});
