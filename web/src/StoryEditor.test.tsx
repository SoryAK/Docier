import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { AchievementDetail } from "./AchievementDetail";
import { AchievementPopout } from "./AchievementPopout";
import { RoleView } from "./RoleView";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { PNG, send } from "./test/career-page";

const complete = vi.fn(async () => ({ text: "{}", model: "local-test" }));
let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  complete.mockClear();
  server = useRealApp({ complete } as never);
});
afterEach(() => {
  cleanup();
  server.close();
  vi.restoreAllMocks();
});

/** A job with one achievement, as Career History has it. */
async function jobWithAchievement(): Promise<{ roleId: string; achievementId: string }> {
  const response = await send("POST", "/api/work-map/roles", {
    kind: "job",
    title: "Support lead",
    organization: "Acme",
    startDate: "2024-01-01",
    isCurrent: true,
    achievements: ["Cut returns"],
  });
  const role = ((await response.json()) as { role: { id: string; achievementIds: string[] } }).role;
  return { roleId: role.id, achievementId: role.achievementIds[0]! };
}

async function readRole(roleId: string): Promise<WorkMapRole> {
  const body = (await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] };
  return body.roles.find((role) => role.id === roleId)!;
}

/** One achievement's page, reloading the role after each save as Career History does. */
function Harness({ roleId, achievementId, onBack = () => {} }: { roleId: string; achievementId: string; onBack?: () => void }) {
  const [roles, setRoles] = useState<WorkMapRole[]>([]);
  const load = () =>
    void fetch("/api/work-map")
      .then((response) => response.json())
      .then((body: { roles: WorkMapRole[] }) => setRoles(body.roles));
  useEffect(load, []);
  const role = roles.find((item) => item.id === roleId);
  return role ? <AchievementDetail role={role} roles={roles} achievementId={achievementId} onBack={onBack} onSaved={load} /> : null;
}

/** Puts text in a box in one go, as pasting does; typing it key by key only slows the test. */
async function fill(user: ReturnType<typeof userEvent.setup>, label: string, text: string) {
  await user.click(screen.getByLabelText(label));
  await user.paste(text);
}

async function writeParts(user: ReturnType<typeof userEvent.setup>) {
  await fill(user, "The problem", "Returns were piling up.");
  await fill(user, "What I did", "I opened an intake desk.");
  await fill(user, "The result", "Returns fell.");
}

describe("the story editor", () => {
  // Two saves and a second opening: longer than the default allows when the whole suite runs at once.
  it("writes, saves, reopens and removes a story", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    const user = userEvent.setup({ delay: null });
    const { unmount } = render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    await fill(user, "The problem", "Returns were piling up.");
    await user.click(screen.getByRole("button", { name: "Save" }));
    // Only the problem is written: a draft.
    expect(await screen.findByText("Story · draft")).toBeTruthy();
    await fill(user, "What I did", "I opened an intake desk.");
    await fill(user, "The result", "Returns fell.");
    await user.click(screen.getByRole("button", { name: "Add a number" }));
    await fill(user, "Number 1", "40%");
    await fill(user, "What number 1 counts", "fewer returns");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Story · not checked yet")).toBeTruthy();

    const saved = (await readRole(roleId)).achievementStories?.[0];
    expect(saved).toMatchObject({
      problem: "Returns were piling up.",
      action: "I opened an intake desk.",
      result: "Returns fell.",
      numbers: [{ value: "40%", label: "fewer returns" }],
    });

    // Opened again, it shows what was saved, in the same fields.
    unmount();
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Story · not checked yet" }));
    expect((screen.getByLabelText("What I did") as HTMLTextAreaElement).value).toBe("I opened an intake desk.");
    expect((screen.getByLabelText("Number 1") as HTMLInputElement).value).toBe("40%");

    vi.spyOn(window, "confirm").mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: "Remove story" }));
    expect(await screen.findByRole("button", { name: "Write the story" })).toBeTruthy();
    expect((await readRole(roleId)).achievementStories?.[0] ?? null).toBeNull();
    // The achievement stays.
    expect((await readRole(roleId)).achievements).toEqual(["Cut returns"]);
  }, 15_000);

  it("keeps the assistant's suggestion only when chosen", async () => {
    await send("POST", "/api/models", { hosting: "local", baseUrl: "http://127.0.0.1:11434/v1", model: "local-test" });
    const { roleId, achievementId } = await jobWithAchievement();
    complete.mockResolvedValueOnce({
      text: JSON.stringify({
        problem: "Returns were piling up at the desk.",
        action: "I opened an intake desk.",
        result: "Returns fell.",
        numbers: [],
        sides: [],
        questions: ["How long did it take?"],
      }),
      model: "local-test",
    });
    const user = userEvent.setup({ delay: null });
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    await fill(user, "The problem", "My own words.");
    await user.click(screen.getByRole("button", { name: "Help me write this" }));

    const problem = await screen.findByRole("group", { name: "Suggested problem" });
    expect(within(problem).getByText("Returns were piling up at the desk.")).toBeTruthy();
    expect(screen.getByText("How long did it take?")).toBeTruthy();

    await user.click(within(problem).getByRole("button", { name: "Discard" }));
    expect((screen.getByLabelText("The problem") as HTMLTextAreaElement).value).toBe("My own words.");
    expect(screen.queryByRole("group", { name: "Suggested problem" })).toBeNull();

    const action = screen.getByRole("group", { name: "Suggested what I did" });
    await user.click(within(action).getByRole("button", { name: "Keep" }));
    expect((screen.getByLabelText("What I did") as HTMLTextAreaElement).value).toBe("I opened an intake desk.");

    // Nothing is saved until Save.
    expect((await readRole(roleId)).achievementStories?.[0] ?? null).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await readRole(roleId)).achievementStories?.[0]).toMatchObject({ problem: "My own words.", action: "I opened an intake desk." }));
  });

  it("warns about a private photo and makes it public on request", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    const form = new FormData();
    form.set("photo", new File([PNG], "floor.png", { type: "image/png" }));
    const uploaded = await fetch(`/api/work-map/roles/${roleId}/photos`, { method: "POST", body: form });
    const mediaId = ((await uploaded.json()) as { media: { id: string } }).media.id;
    const user = userEvent.setup({ delay: null });
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    await user.click(screen.getByRole("checkbox", { name: /Use photo/ }));
    expect(screen.getByText("Private: won't show on your page")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Make public" }));
    await waitFor(() => expect(screen.queryByText("Private: won't show on your page")).toBeNull());
    expect((await readRole(roleId)).media.find((item) => item.id === mediaId)?.isPublic).toBe(true);

    await user.selectOptions(screen.getByLabelText("Before or after"), "after");
    await fill(user, "Caption", "The new desk");
    await writeParts(user);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () =>
      expect((await readRole(roleId)).achievementStories?.[0]?.photos).toEqual([{ mediaId, when: "after", caption: "The new desk" }]),
    );
  });

  it("checks a story from the editor", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    const user = userEvent.setup({ delay: null });
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    await writeParts(user);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Story · not checked yet")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Check it now" }));
    expect(await screen.findByText("Nothing here is under an NDA or confidential to an employer.")).toBeTruthy();
    expect(screen.getByText("No one can be identified without their consent, children especially.")).toBeTruthy();
    expect(screen.getByText("The sources are public.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByText("Story · ready")).toBeTruthy();
  });

  it("leaves a story off and turns it back on", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    const user = userEvent.setup({ delay: null });
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    await writeParts(user);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(await screen.findByRole("button", { name: "Check it now" }));
    await user.click(await screen.findByRole("button", { name: "Leave it off" }));
    expect(await screen.findByText("Story · left off")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Turn it back on" }));
    expect(await screen.findByText("Story · not checked yet")).toBeTruthy();
    expect((await readRole(roleId)).achievementStories?.[0]?.check).toBeNull();
  });

  it("groups sources by side and moves one on Save", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    await send("POST", `/api/work-map/roles/${roleId}/linked-evidence`, {
      url: "https://news.example.com/intake",
      title: "Intake news",
      outlet: "Daily",
      kind: "article",
      credit: "names-me",
      pin: { kind: "achievement", id: achievementId },
    });
    const user = userEvent.setup({ delay: null });
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    const mine = screen.getByRole("group", { name: "My part" });
    expect(within(mine).getByText("Intake news")).toBeTruthy();
    await user.click(within(mine).getByRole("button", { name: "Move to The problem was real" }));
    expect(within(screen.getByRole("group", { name: "The problem was real" })).getByText("Intake news")).toBeTruthy();
    await writeParts(user);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await readRole(roleId)).linkedEvidence[0]?.pin).toMatchObject({ side: "problem" }));
  });

  it("says when there are no outside sources yet", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    const user = userEvent.setup({ delay: null });
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    expect(screen.getByText("No outside sources yet")).toBeTruthy();
  });

  it("says plainly when the assistant couldn't draft", async () => {
    await send("POST", "/api/models", { hosting: "local", baseUrl: "http://127.0.0.1:11434/v1", model: "local-test" });
    const { roleId, achievementId } = await jobWithAchievement();
    complete.mockResolvedValueOnce({ text: "Here is a story!", model: "local-test" });
    const user = userEvent.setup({ delay: null });
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    await user.click(screen.getByRole("button", { name: "Help me write this" }));
    expect(await screen.findByText("Couldn't draft this. Try again or write it yourself.")).toBeTruthy();
  });

  it("asks before sending career text to a cloud model", async () => {
    await send("POST", "/api/models", { hosting: "cloud", baseUrl: "https://api.openai.com/v1", model: "gpt-4.1", apiKey: "sk-test" });
    const { roleId, achievementId } = await jobWithAchievement();
    const user = userEvent.setup({ delay: null });
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    await user.click(screen.getByRole("button", { name: "Help me write this" }));
    expect(await screen.findByText(/This uses a cloud model/)).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Vault gist may leave this machine" })).toBeTruthy();
    expect(complete).not.toHaveBeenCalled();
  });

  it("asks before the Story control or the way back closes unsaved text", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    const onBack = vi.fn();
    const user = userEvent.setup({ delay: null });
    render(<Harness roleId={roleId} achievementId={achievementId} onBack={onBack} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    await fill(user, "The problem", "Not saved yet.");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(screen.getByRole("button", { name: "Write the story" }));
    expect((screen.getByLabelText("The problem") as HTMLTextAreaElement).value).toBe("Not saved yet.");
    await user.click(screen.getByRole("button", { name: "All achievements" }));
    expect(onBack).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledTimes(2);
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: "Write the story" }));
    expect(screen.queryByLabelText("The problem")).toBeNull();
    // With nothing unsaved, the way back doesn't ask.
    confirm.mockClear();
    await user.click(screen.getByRole("button", { name: "All achievements" }));
    expect(onBack).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks before Escape or a click outside closes the window with unsaved text", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    const role = await readRole(roleId);
    const onClose = vi.fn();
    const user = userEvent.setup({ delay: null });
    render(<AchievementPopout role={role} roles={[role]} achievementId={achievementId} onClose={onClose} onSaved={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    await fill(user, "The problem", "Not saved yet.");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const dialog = document.querySelector("dialog")!;
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    fireEvent.click(dialog);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledTimes(3);
    confirm.mockReturnValue(true);
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("makes a private source public, keeping its side", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    const added = await send("POST", `/api/work-map/roles/${roleId}/linked-evidence`, {
      url: "https://news.example.com/intake",
      title: "Intake news",
      outlet: "Daily",
      kind: "article",
      credit: "names-me",
      pin: { kind: "achievement", id: achievementId },
    });
    const evidenceId = ((await added.json()) as { linkedEvidence: { id: string } }).linkedEvidence.id;
    await send("PUT", `/api/work-map/roles/${roleId}/linked-evidence/${evidenceId}/side`, { side: "problem" });
    const user = userEvent.setup({ delay: null });
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    const problem = screen.getByRole("group", { name: "The problem was real" });
    expect(within(problem).getByText("Private: won't show on your page")).toBeTruthy();
    await user.click(within(problem).getByRole("button", { name: "Make public" }));
    await waitFor(() => expect(screen.queryByText("Private: won't show on your page")).toBeNull());
    const source = (await readRole(roleId)).linkedEvidence.find((item) => item.id === evidenceId)!;
    expect(source.isPublic).toBe(true);
    expect(source.pin).toMatchObject({ kind: "achievement", id: achievementId, side: "problem" });
  });

  it("shows a story on the jobs it also appears on, and opens it in its own job's editor", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    const otherId = await server.addRole("Giants Direct");
    await send("PUT", `/api/work-map/roles/${roleId}/achievements/${achievementId}/story`, {
      problem: "Returns were piling up.",
      action: "I opened an intake desk.",
      result: "Returns fell.",
      alsoOn: [otherId],
    });
    const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
    const user = userEvent.setup({ delay: null });
    render(<RoleView role={roles.find((item) => item.id === otherId)!} roles={roles} onSaved={() => {}} />);
    await user.click(screen.getByRole("tab", { name: /Achievements/ }));
    const list = screen.getByRole("region", { name: "Stories from other jobs" });
    expect(within(list).getByText("Cut returns")).toBeTruthy();
    expect(within(list).getByText("from Support lead")).toBeTruthy();
    await user.click(within(list).getByRole("button", { name: "Open story: Cut returns" }));
    const window = await screen.findByRole("dialog");
    expect(within(window).getByText("Acme · Support lead")).toBeTruthy();
    expect((within(window).getByLabelText("What I did") as HTMLTextAreaElement).value).toBe("I opened an intake desk.");
  });

  it("takes what the server kept after Save, so nothing looks unsaved", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    const goneId = await server.addRole("Gone Co");
    const user = userEvent.setup({ delay: null });
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    await user.click(await screen.findByRole("button", { name: "Write the story" }));
    await writeParts(user);
    await user.click(screen.getByRole("checkbox", { name: /Gone Co/ }));
    // The job goes in another window before Save; the server drops it from the story.
    await send("DELETE", `/api/work-map/roles/${goneId}`);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Story · not checked yet")).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Check it now" }) as HTMLButtonElement).disabled).toBe(false));
    expect((await readRole(roleId)).achievementStories?.[0]?.alsoOn).toEqual([]);
  });

  it("gives other refusals the plain message, not the cloud question", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    const inner = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === "/api/agency/runs"
        ? new Response(JSON.stringify({ error: "grant-expired" }), { status: 403, headers: { "content-type": "application/json" } })
        : inner(input, init)) as typeof fetch;
    try {
      const user = userEvent.setup({ delay: null });
      render(<Harness roleId={roleId} achievementId={achievementId} />);
      await user.click(await screen.findByRole("button", { name: "Write the story" }));
      await user.click(screen.getByRole("button", { name: "Help me write this" }));
      expect(await screen.findByText("Couldn't draft this. Try again or write it yourself.")).toBeTruthy();
      expect(screen.queryByRole("checkbox", { name: "Vault gist may leave this machine" })).toBeNull();
    } finally {
      globalThis.fetch = inner;
    }
  });
});

describe("rewording or deleting an achievement with a story", () => {
  const story = { problem: "Returns piled up.", action: "I rewrote the guide.", result: "Fewer returns.", numbers: [], photos: [], alsoOn: [], featured: false };

  it("keeps the story when the wording is edited", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    await send("PUT", `/api/work-map/roles/${roleId}/achievements/${achievementId}/story`, story);
    const user = userEvent.setup();
    render(<Harness roleId={roleId} achievementId={achievementId} />);
    const section = (await screen.findByRole("heading", { name: "Description" })).closest("section")!;
    await user.click(within(section).getByRole("button", { name: /Edit/ }));
    await user.clear(screen.getByLabelText("Description"));
    await user.paste("Cut returns by a third");
    await user.click(within(section).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await readRole(roleId)).achievements).toEqual(["Cut returns by a third"]));
    const role = await readRole(roleId);
    expect(role.achievementIds).toEqual([achievementId]);
    expect(role.achievementStories?.[0]).toMatchObject({ problem: "Returns piled up." });
  });

  it("offers to delete a line an import left out, and deleting takes its story too", async () => {
    const { roleId, achievementId } = await jobWithAchievement();
    await send("PUT", `/api/work-map/roles/${roleId}/achievements/${achievementId}/story`, story);
    // A later resume import that didn't have the line flags it.
    server.db.prepare("UPDATE work_history SET achievements_json = json_set(achievements_json, '$[0].story.unmatched', json('true')) WHERE id = ?").run(roleId);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const onBack = vi.fn();
    const user = userEvent.setup();
    render(<Harness roleId={roleId} achievementId={achievementId} onBack={onBack} />);
    const note = await screen.findByRole("note");
    expect(note.textContent).toContain("Your last resume import didn't include this line");
    expect(note.textContent).not.toMatch(/merge/i);
    await user.click(within(note).getByRole("button", { name: "Delete this achievement" }));
    await waitFor(async () => expect((await readRole(roleId)).achievements).toEqual([]));
    expect(onBack).toHaveBeenCalled();
  });
});
