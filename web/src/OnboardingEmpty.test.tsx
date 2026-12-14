import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Onboarding } from "./Onboarding";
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

async function start() {
  const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Onboarding>[0]["initialProfile"] };
  render(<Onboarding initialProfile={me.profile} onFinished={() => {}} />);
}

async function toResume(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByRole("textbox", { name: /First name/ }), "Avery");
  await user.click(screen.getByRole("button", { name: "Continue" }));
  await user.click(await screen.findByRole("button", { name: /Skip, I'll add jobs myself/ }));
}

describe("first run with nothing filled in", () => {
  it("shows where you are once, in the side panel, as you go through the steps", async () => {
    const user = userEvent.setup();
    await start();
    const panel = screen.getByRole("navigation", { name: "Main" });
    expect(await within(panel).findByText("Profile · 1 of 4")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Onboarding progress" })).toBeNull();
    await toResume(user);
    expect(await within(panel).findByText("Resume · 3 of 4")).toBeTruthy();
  });

  it("fills in the account row at the foot of the side panel as you type your name", async () => {
    const user = userEvent.setup();
    await start();
    const panel = screen.getByRole("navigation", { name: "Main" });
    expect(within(panel).getByRole("button", { name: /^Your name/ })).toBeTruthy();
    await user.type(await screen.findByRole("textbox", { name: /First name/ }), "Avery");
    expect(within(panel).getByRole("button", { name: /^Avery/ })).toBeTruthy();
  });

  it("points at the missing name when Continue is pressed", async () => {
    const user = userEvent.setup();
    await start();
    const continueButton = await screen.findByRole("button", { name: "Continue" });
    expect(continueButton.getAttribute("aria-disabled")).not.toBe("true");
    expect((continueButton as HTMLButtonElement).disabled).toBe(false);
    await user.click(continueButton);
    const first = screen.getByRole("textbox", { name: /First name/ });
    expect(document.activeElement).toBe(first);
    expect(screen.getAllByText("Add your first name to continue.").length).toBeGreaterThan(0);
  });

  it("says inside the card that a resume isn't read without a model, and where to add one later", async () => {
    const user = userEvent.setup();
    await start();
    await toResume(user);
    const card = (await screen.findByRole("heading", { name: /Import your resumes/ })).closest("section")!;
    expect(within(card).getByText(/Without a model, the resume is stored but not read/)).toBeTruthy();
    expect(within(card).getByText(/PDF, Word or text/)).toBeTruthy();
    expect(screen.getByText(/later from My Docs/)).toBeTruthy();
  });

  it("leads with adding a job when there are no roles", async () => {
    const user = userEvent.setup();
    await start();
    await toResume(user);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    const addJob = await screen.findByRole("button", { name: "Add job" });
    const card = addJob.closest(".onboarding-card") as HTMLElement;
    expect(addJob.getAttribute("data-variant") ?? addJob.className).toMatch(/primary/);
    expect(within(card).getByText("Nothing is saved until you continue.")).toBeTruthy();
  });
});

describe("choosing a model", () => {
  it("says what Continue is waiting for", async () => {
    const user = userEvent.setup();
    await start();
    await user.type(await screen.findByRole("textbox", { name: /First name/ }), "Avery");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Choose Local or Cloud to continue, or skip and add your jobs yourself.")).toBeTruthy();
  });
});

describe("restoring a backup instead of first run", () => {
  it("brings a whole career back from the first screen, and first run counts as done", async () => {
    // A Docier that finished first run, backed up, then a fresh install.
    await fetch("/api/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fullName: "Avery Lee" }),
    });
    await server.addRole("Giants Direct");
    await fetch("/api/onboarding/complete", { method: "POST" });
    const backup = await (await fetch("/api/portability/export")).arrayBuffer();
    server.db.exec(
      "DELETE FROM work_history; UPDATE profiles SET full_name = '', first_name = '', last_name = '', onboarding_completed_at = NULL",
    );

    const onRestored = vi.fn();
    const me = (await (await fetch("/api/me")).json()) as { profile: Parameters<typeof Onboarding>[0]["initialProfile"] };
    // Nothing of the name is left before the restore, so it can only come back from the backup.
    expect(me.profile.fullName).toBe("");
    render(<Onboarding initialProfile={me.profile} onFinished={() => {}} onRestored={onRestored} />);
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole("button", { name: "Already use Docier? Restore a backup" }));

    // A fresh install has nothing to mix with, so the window says what will happen instead.
    expect(await screen.findByText("Your career, profile and files come back from the backup, and you go straight to Home.")).toBeTruthy();
    expect(screen.queryByText(/Anything new you've added since the backup stays/)).toBeNull();
    expect(screen.queryByText(/Export a backup of what's here now/)).toBeNull();

    await user.upload(
      // The restore window's own field; the profile step's photo chooser is a file field too.
      document.querySelector<HTMLInputElement>('input[type=file][accept*="zip"]')!,
      new File([backup], "docier-backup.zip", { type: "application/zip" }),
    );
    await user.click(screen.getByRole("button", { name: "Restore", hidden: true }));
    // Docier is already open, so the last step only says the backup is back and takes you Home.
    expect(await screen.findByText("Your backup is back, with your career, profile and files.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open Docier", hidden: true })).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Go to Home", hidden: true }));
    expect(onRestored).toHaveBeenCalledOnce();

    const after = (await (await fetch("/api/me")).json()) as { profile: { fullName: string; onboardingCompletedAt: string | null } };
    expect(after.profile.fullName).toBe("Avery Lee");
    expect(after.profile.onboardingCompletedAt).toBeTruthy();
  });
});
