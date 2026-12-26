import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CareerWorkspace } from "./CareerWorkspace";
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

async function seedApplication(): Promise<string> {
  const made = (await (await send("POST", "/api/opportunities", { kind: "role", title: "Clinical Nurse Manager", organization: "Jefferson Health", fitSummary: "" })).json()) as {
    opportunity: { id: string };
  };
  const app = (await (await send("POST", `/api/opportunities/${made.opportunity.id}/applications`, { nextStep: "Choose a resume revision" })).json()) as {
    application: { id: string };
  };
  return app.application.id;
}

describe("Opportunities page schedule forms", () => {
  it("lists an application's interviews and opens the same form", async () => {
    const applicationId = await seedApplication();
    await send("POST", `/api/applications/${applicationId}/interviews`, { kind: "panel", scheduledAt: "2026-12-15T10:00", notes: "" });
    render(<CareerWorkspace page="opportunities" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^Panel · 2026-12-15/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Edit interview")).toBeTruthy();
    expect((within(dialog).getByLabelText(/^Date and time/) as HTMLInputElement).value).toBe("2026-12-15T10:00");
  });

  it("adds an offer decision from an application", async () => {
    await seedApplication();
    render(<CareerWorkspace page="opportunities" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add offer" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("New offer decision")).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/^Summary/), "Charge Nurse, nights");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await screen.findByRole("button", { name: "Offer decision · no date" });
  });

  it("adds a task to a plan from Opportunities", async () => {
    await send("POST", "/api/plans", { title: "Job search plan", horizon: "90 days" });
    render(<CareerWorkspace page="opportunities" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add task" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("New task")).toBeTruthy();
    expect(within(dialog).getByText("Job search plan")).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/^Title/), "Call Mercy HR");
    fireEvent.change(within(dialog).getByLabelText("Due date"), { target: { value: "2026-12-16" } });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await screen.findByRole("button", { name: "Call Mercy HR · 2026-12-16" });
  });

  it("offers no new interview or offer on a closed application", async () => {
    const applicationId = await seedApplication();
    await send("POST", `/api/applications/${applicationId}/transition`, { stage: "withdrawn" });
    render(<CareerWorkspace page="opportunities" />);
    await screen.findByText("Clinical Nurse Manager");
    await screen.findByText("withdrawn");
    expect(screen.queryByRole("button", { name: "Add interview" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add offer" })).toBeNull();
  });
});

describe("Add task on completed plans", () => {
  it("is not offered on a completed plan", async () => {
    await send("POST", "/api/plans", { title: "Job search plan", horizon: "90 days" });
    await send("POST", "/api/plans", { title: "Old plan", horizon: "30 days" });
    server.db.prepare("UPDATE career_plans SET status = 'completed' WHERE title = ?").run("Old plan");
    render(<CareerWorkspace page="opportunities" />);
    await screen.findByText(/Old plan · 30 days/);
    expect(screen.getAllByRole("button", { name: "Add task" }).length).toBe(1);
  });
});

describe("Blank interview kind", () => {
  it("reads Interview in the list", async () => {
    const applicationId = await seedApplication();
    await send("POST", `/api/applications/${applicationId}/interviews`, { kind: "panel", scheduledAt: "2026-12-15T10:00", notes: "" });
    server.db.prepare("UPDATE interviews SET kind = ''").run();
    render(<CareerWorkspace page="opportunities" />);
    await screen.findByRole("button", { name: /^Interview · 2026-12-15/ });
  });
});

describe("A stored date the forms can't read", () => {
  async function taskDue(): Promise<string | null> {
    const body = (await (await send("GET", "/api/career-management")).json()) as { plans: Array<{ tasks: Array<{ title: string; due_on: string | null }> }> };
    return body.plans.flatMap((plan) => plan.tasks).find((task) => task.title.startsWith("Call Mercy"))?.due_on ?? null;
  }

  it("keeps it when only the title changes, and says what it is", async () => {
    await send("POST", "/api/plans", { title: "Job search plan", horizon: "90 days", tasks: [{ title: "Call Mercy HR", dueOn: "12/15/2026" }] });
    render(<CareerWorkspace page="opportunities" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^Call Mercy HR/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/12\/15\/2026/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/^Title/), " today");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await taskDue()).toBe("12/15/2026");
  });

  it("drops it only when you clear it or pick a date", async () => {
    await send("POST", "/api/plans", { title: "Job search plan", horizon: "90 days", tasks: [{ title: "Call Mercy HR", dueOn: "12/15/2026" }] });
    render(<CareerWorkspace page="opportunities" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^Call Mercy HR/ }));
    let dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Clear it" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await taskDue()).toBeNull();

    await send("POST", "/api/plans", { title: "Second plan", horizon: "90 days", tasks: [{ title: "Call Mercy again", dueOn: "soon" }] });
    cleanup();
    render(<CareerWorkspace page="opportunities" />);
    await user.click(await screen.findByRole("button", { name: /^Call Mercy again/ }));
    dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Due date"), { target: { value: "2026-12-18" } });
    expect(within(dialog).queryByText(/soon/)).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await taskDue()).toBe("2026-12-18");
  });

  it("keeps an offer's unreadable decide-by date when only the summary changes", async () => {
    const applicationId = await seedApplication();
    await send("POST", `/api/applications/${applicationId}/offers`, { summary: "Charge Nurse", decisionDueAt: "end of month" });
    render(<CareerWorkspace page="opportunities" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^Offer decision/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/end of month/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/^Summary/), ", nights");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const body = (await (await send("GET", "/api/career-management")).json()) as { offers?: Array<{ decision_due_at: string | null }> };
    const stored = JSON.stringify(body);
    expect(stored).toContain("end of month");
  });
});
