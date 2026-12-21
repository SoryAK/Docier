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
