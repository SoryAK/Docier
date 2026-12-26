import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { localDay, type ScheduleFeed } from "@core/home-schedule";
import { useEffect, useState } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScheduleCard } from "./ScheduleCard";
import { InterviewForm, OfferForm } from "./ScheduleForms";
import { send } from "./test/career-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { scheduleFirstLoaded, editFromCard, addKind } from "./test/schedule-view";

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
    await addKind(user, region, "Task");
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Title/), "Call Mercy HR");
    await user.type(within(dialog).getByLabelText("Due date"), "2026-12-16");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await within(region).findByText("Call Mercy HR");
    const heading = within(region).getByText("Wed 16");
    expect(heading.compareDocumentPosition(within(region).getByText("Call Mercy HR")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("stays open while a save is still on its way", async () => {
    await seedPlan();
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    await within(region).findByText("Follow up with Jefferson");
    const user = userEvent.setup();
    await addKind(user, region, "Task");
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Title/), "Call Mercy HR");
    await user.type(within(dialog).getByLabelText("Due date"), "2026-12-16");
    // The save's answer is held back.
    const realFetch = globalThis.fetch;
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "POST") await held;
      return realFetch(input, init);
    }) as typeof fetch;
    try {
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).not.toBeNull();
      const close = within(dialog).getAllByRole("button").find((button) => /close/i.test(button.getAttribute("aria-label") ?? button.textContent ?? ""));
      expect(close).toBeTruthy();
      fireEvent.click(close!);
      expect(screen.queryByRole("dialog")).not.toBeNull();
      release();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await within(region).findByText("Call Mercy HR");
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("adds a task to a new plan", async () => {
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    await scheduleFirstLoaded(region);
    const user = userEvent.setup();
    await addKind(user, region, "Task");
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
    await scheduleFirstLoaded(region);
    const user = userEvent.setup();
    await addKind(user, region, "Task");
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
    await editFromCard(user);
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
    await scheduleFirstLoaded(region);
    const user = userEvent.setup();
    await addKind(user, region, "Task");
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
    await addKind(user, region, "Task");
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
    await editFromCard(user);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    const alert = await screen.findByRole("alertdialog");
    expect(within(alert).getByText('Remove the task "Follow up with Jefferson"?')).toBeTruthy();
    await user.click(within(alert).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(within(region).queryByText("Follow up with Jefferson")).toBeNull());
    expect((await plans())[0]!.tasks.map((t) => t.title)).toEqual(["Send thank-you notes"]);
  });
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

/** The interview or offer form on its own, as the application page opens it, with the schedule it reads. */
function ApplicationForm({ kind, editingId, onOpenOpportunities = () => {} }: { kind: "interview" | "offer"; editingId?: string; onOpenOpportunities?: () => void }) {
  const [feed, setFeed] = useState<ScheduleFeed | null>(null);
  const [isOpen, setOpen] = useState(true);
  useEffect(() => {
    void fetch("/api/career-management")
      .then((response) => response.json())
      .then((body: ScheduleFeed) => setFeed(body));
  }, []);
  if (!feed) return null;
  const common = { feed, isOpen, onClose: () => setOpen(false), onSaved: () => {}, onOpenOpportunities };
  return kind === "interview" ? (
    <InterviewForm {...common} editing={editingId ? { interviewId: editingId } : null} />
  ) : (
    <OfferForm {...common} editing={editingId ? { offerId: editingId } : null} />
  );
}

async function interviews() {
  return ((await (await send("GET", "/api/career-management")).json()) as { interviews: Array<{ id: string; kind: string; scheduled_at: string }> }).interviews;
}

describe("Interview and offer forms", () => {
  it("adds an interview", async () => {
    await seedApplication();
    render(<ApplicationForm kind="interview" />);
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    expect(within(dialog).getByText("New interview")).toBeTruthy();
    await user.click(within(dialog).getByRole("combobox", { name: "Kind" }));
    await user.click(await screen.findByRole("option", { name: "Panel" }));
    fireEvent.change(within(dialog).getByLabelText(/^Date and time/), { target: { value: "2026-12-15T10:00" } });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await interviews()).map((i) => [i.kind, i.scheduled_at])).toEqual([["panel", "2026-12-15T10:00"]]);
  });

  it("adds an offer decision", async () => {
    await seedApplication();
    render(<ApplicationForm kind="offer" />);
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    expect(within(dialog).getByText("New offer decision")).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/^Summary/), "Charge Nurse, nights");
    fireEvent.change(within(dialog).getByLabelText("Decide by"), { target: { value: "2026-12-17" } });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const stored = (await (await send("GET", "/api/career-management")).json()) as { offers: Array<{ summary: string; decision_due_at: string }> };
    expect(stored.offers.map((o) => [o.summary, o.decision_due_at])).toEqual([["Charge Nurse, nights", "2026-12-17"]]);
  });

  it("keeps an unknown kind as Other", async () => {
    const applicationId = await seedApplication();
    await send("POST", `/api/applications/${applicationId}/interviews`, { kind: "Coffee chat", scheduledAt: "2026-12-15T10:00", notes: "" });
    render(<ApplicationForm kind="interview" editingId={(await interviews())[0]!.id} />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Edit interview")).toBeTruthy();
    expect(within(dialog).getByRole("combobox", { name: "Kind" }).textContent).toContain("Other");
    expect((within(dialog).getByLabelText("Kind name") as HTMLInputElement).value).toBe("Coffee chat");
    expect((within(dialog).getByLabelText(/^Date and time/) as HTMLInputElement).value).toBe("2026-12-15T10:00");
  });

  it("points to Opportunities without an application", async () => {
    const open = vi.fn();
    render(<ApplicationForm kind="interview" onOpenOpportunities={open} />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Start an application on Opportunities first")).toBeTruthy();
    await userEvent.setup().click(within(dialog).getByRole("button", { name: "Open Opportunities" }));
    expect(open).toHaveBeenCalled();
  });

  it("removes a stored interview", async () => {
    const applicationId = await seedApplication();
    await send("POST", `/api/applications/${applicationId}/interviews`, { kind: "panel", scheduledAt: "2026-12-15T10:00", notes: "" });
    render(<ApplicationForm kind="interview" editingId={(await interviews())[0]!.id} />);
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    const alert = await screen.findByRole("alertdialog");
    expect(within(alert).getByText("Remove the interview with Jefferson Health?")).toBeTruthy();
    await user.click(within(alert).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(await interviews()).toEqual([]));
  });
});

describe("Fixed rows and stored dates in the schedule forms", () => {
  it("fills the due date with the local day of a stored time", async () => {
    await seedPlan();
    const plan = (await (await send("GET", "/api/career-management")).json()) as { plans: Array<{ tasks: Array<{ id: string; title: string }> }> };
    const task = plan.plans[0]!.tasks.find((t) => t.title === "Send thank-you notes")!;
    server.db.prepare("UPDATE career_tasks SET due_on = ? WHERE id = ?").run("2026-12-15T12:00:00Z", task.id);
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Send thank-you notes/ }));
    await editFromCard(user);
    const dialog = await screen.findByRole("dialog");
    // Its local day: the 15th in New York, the 16th in Auckland.
    expect((within(dialog).getByLabelText("Due date") as HTMLInputElement).value).toBe(localDay(new Date("2026-12-15T12:00:00Z")));
  });

  it("reads the fixed plan as a term and its definition", async () => {
    await seedPlan();
    render(card());
    const region = await screen.findByRole("region", { name: "Schedule" });
    const user = userEvent.setup();
    await user.click(await within(region).findByRole("button", { name: /^Follow up with Jefferson/ }));
    await editFromCard(user);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("term").textContent).toBe("Plan");
    expect(within(dialog).getByRole("definition").textContent).toBe("Job search plan");
  });

  it("reads the fixed application as a term and its definition", async () => {
    const applicationId = await seedApplication();
    await send("POST", `/api/applications/${applicationId}/interviews`, { kind: "panel", scheduledAt: "2026-12-15T10:00", notes: "" });
    render(<ApplicationForm kind="interview" editingId={(await interviews())[0]!.id} />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("term").textContent).toBe("Application");
    expect(within(dialog).getByRole("definition").textContent).toMatch(/Jefferson Health/);
  });
});
