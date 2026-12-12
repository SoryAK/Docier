import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeBar } from "./HomeBar";
import { StoryCheckDialog, type UncheckedStory } from "./StoryCheckDialog";
import { publishCareerPage } from "./publish-page";
import { stubBrowser, useRealApp } from "./test/app-fetch";
import { fakeCanvas } from "./test/canvas";

let server: ReturnType<typeof useRealApp>;
let canvas: ReturnType<typeof fakeCanvas>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
  canvas = fakeCanvas();
});
afterEach(() => {
  cleanup();
  canvas.restore();
  server.close();
});

const json = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Two jobs, each with a story, and a page that can be published. */
async function twoStories(): Promise<UncheckedStory[]> {
  for (const name of ["Acme", "Beta"]) {
    const made = await fetch("/api/work-map/roles", json("POST", { kind: "job", title: `Lead at ${name}`, organization: name, startDate: "2024-01-01", isCurrent: true, achievements: [`Cut ${name} returns`] }));
    const role = ((await made.json()) as { role: { id: string; achievementIds: string[] } }).role;
    await fetch(
      `/api/work-map/roles/${role.id}/achievements/${role.achievementIds[0]}/story`,
      json("PUT", { problem: `${name} orders were late.`, action: "I rebuilt the route.", result: `${name} orders went out on time.`, numbers: [], photos: [], alsoOn: [], featured: false }),
    );
  }
  await fetch("/api/profile", json("PUT", { fullName: "Sory Kaba" }));
  await fetch("/api/work-map/settings", json("PUT", { slug: "sory", visibility: "unlisted", sections: ["profile", "history", "stories"] }));
  const stopped = await publishCareerPage();
  expect(stopped.status).toBe(409);
  return ((await stopped.json()) as { stories: UncheckedStory[] }).stories;
}

describe("the story check in the publish flow", () => {
  it("asks once per new story, then publishes", async () => {
    const stories = await twoStories();
    expect(stories).toHaveLength(2);
    const onDone = vi.fn();
    const user = userEvent.setup();
    render(<StoryCheckDialog stories={stories} onDone={onDone} />);
    expect(await screen.findAllByText("Nothing here is under an NDA or confidential to an employer.")).toHaveLength(2);
    expect(await screen.findAllByText(/orders were late./, { selector: "p" })).toHaveLength(2);

    await user.click(screen.getAllByRole("button", { name: "Confirm" })[0]!);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Confirm" })).toHaveLength(1));
    expect(onDone).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("decided"));

    const published = await publishCareerPage();
    expect(published.status).toBe(201);
  });

  it("publishes the rest when one story is left off", async () => {
    const stories = await twoStories();
    const onDone = vi.fn();
    const user = userEvent.setup();
    render(<StoryCheckDialog stories={stories} onDone={onDone} />);
    await user.click((await screen.findAllByRole("button", { name: "Leave it off" }))[0]!);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Confirm" })).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("decided"));

    const published = await publishCareerPage();
    expect(published.status).toBe(201);
    const body = (await published.json()) as { projection: { roles: Array<{ stories: unknown[] }> } };
    expect(body.projection.roles.flatMap((role) => role.stories)).toHaveLength(1);
  });

  it("publishes nothing when closed without a choice", async () => {
    const stories = await twoStories();
    const onDone = vi.fn();
    const user = userEvent.setup();
    render(<StoryCheckDialog stories={stories} onDone={onDone} />);
    await user.click(await screen.findByRole("button", { name: "Close" }));
    expect(screen.getByRole("button", { name: "Publish without them" })).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Don't publish" }));
    expect(onDone).toHaveBeenCalledWith("cancel");
    expect(server.db.prepare("SELECT COUNT(*) AS n FROM interactive_projections").get()).toEqual({ n: 0 });
  });

  it("publishes without the unchecked stories only on Publish without them", async () => {
    const stories = await twoStories();
    const onDone = vi.fn();
    const user = userEvent.setup();
    render(<StoryCheckDialog stories={stories} onDone={onDone} />);
    await user.click(await screen.findByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Publish without them" }));
    expect(onDone).toHaveBeenCalledWith("skip");
    expect((await publishCareerPage({ skipUnchecked: true })).status).toBe(201);
  });

  it("publishes the rest when a story changed after the dialog opened", async () => {
    const stories = await twoStories();
    const onDone = vi.fn();
    const user = userEvent.setup();
    render(<StoryCheckDialog stories={stories} onDone={onDone} />);
    await screen.findAllByRole("button", { name: "Confirm" });
    // Edited in another window: its old hash no longer matches.
    const edit = { problem: "Changed problem.", action: "I rebuilt the route.", result: "Changed result.", numbers: [], photos: [], alsoOn: [], featured: false };
    const changed = stories[0]!;
    expect((await fetch(`/api/work-map/roles/${changed.roleId}/achievements/${changed.achievementId}/story`, json("PUT", edit))).ok).toBe(true);

    for (let i = 0; i < 2; i += 1) await user.click(screen.getAllByRole("button", { name: "Confirm" })[0]!);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("skip"));
    expect(screen.getByText(/asked again next time/)).toBeTruthy();

    const published = await publishCareerPage({ skipUnchecked: true });
    expect(published.status).toBe(201);
    const body = (await published.json()) as { projection: { roles: Array<{ stories: unknown[] }> } };
    const shown = body.projection.roles.flatMap((role) => role.stories);
    expect(shown).toHaveLength(1);
    expect(JSON.stringify(shown)).not.toContain("Changed problem.");
  });

  it("publishes once from the Publish button after the stories are confirmed", async () => {
    await twoStories();
    const user = userEvent.setup();
    const calls = vi.spyOn(globalThis, "fetch");
    render(
      <HomeBar name="Sory" menuExpanded={false} onMenu={() => {}} onSettings={() => {}} onRestore={() => {}} onSearch={() => {}} bioMode={"view" as never} onBioMode={() => {}} onPreview={() => {}} />,
    );
    await user.click(await screen.findByRole("button", { name: "Publish menu" }));
    await user.click(await screen.findByRole("menuitem", { name: "Publish…" }));
    await user.click(await screen.findByRole("menuitem", { name: "Confirm publish" }));
    for (let i = 0; i < 2; i += 1) await user.click((await screen.findAllByRole("button", { name: "Confirm" }))[0]!);
    await waitFor(() => expect(screen.getByText(/Published this Work Map snapshot/)).toBeTruthy());
    const posts = calls.mock.calls.filter(([url, init]) => String(url).endsWith("/api/work-map/publish") && init?.method === "POST");
    // One stopped by the check, one that went through.
    expect(posts).toHaveLength(2);
    expect(server.db.prepare("SELECT COUNT(*) AS n FROM interactive_projections").get()).toEqual({ n: 1 });
  });

  it("publishes without a story changed while the Publish button's check was open, then says it is waiting", async () => {
    const stories = await twoStories();
    const user = userEvent.setup();
    const calls = vi.spyOn(globalThis, "fetch");
    render(
      <HomeBar name="Sory" menuExpanded={false} onMenu={() => {}} onSettings={() => {}} onRestore={() => {}} onSearch={() => {}} bioMode={"view" as never} onBioMode={() => {}} onPreview={() => {}} />,
    );
    await user.click(await screen.findByRole("button", { name: "Publish menu" }));
    await user.click(await screen.findByRole("menuitem", { name: "Publish…" }));
    await user.click(await screen.findByRole("menuitem", { name: "Confirm publish" }));
    await screen.findAllByRole("button", { name: "Confirm" });
    // Edited in another window while the check is open: its old hash no longer matches.
    const changed = stories[0]!;
    const edit = { problem: "Changed problem.", action: "I rebuilt the route.", result: "Changed result.", numbers: [], photos: [], alsoOn: [], featured: false };
    expect((await fetch(`/api/work-map/roles/${changed.roleId}/achievements/${changed.achievementId}/story`, json("PUT", edit))).ok).toBe(true);
    for (let i = 0; i < 2; i += 1) await user.click((await screen.findAllByRole("button", { name: "Confirm" }))[0]!);
    await waitFor(() => expect(screen.getByText(/Published this Work Map snapshot/)).toBeTruthy());

    const posts = calls.mock.calls.filter(([url, init]) => String(url).endsWith("/api/work-map/publish") && init?.method === "POST");
    expect(posts).toHaveLength(2);
    expect(JSON.parse(String(posts[0]![1]!.body))).not.toHaveProperty("skipUnchecked");
    expect(JSON.parse(String(posts[1]![1]!.body))).toMatchObject({ skipUnchecked: true });
    const row = server.db.prepare("SELECT projection_json FROM interactive_projections").get() as { projection_json: string };
    expect(row.projection_json).toContain("Beta orders were late.");
    expect(row.projection_json).not.toContain("Changed problem.");

    // The changed story still waits for its check, so the Relay doesn't read as up to date.
    await waitFor(async () => {
      const relay = ((await (await fetch("/api/work-map/relay")).json()) as { relay: { changes?: string[] } }).relay;
      expect(relay.changes).toContain("1 story waiting for its check");
    });
    await user.click(await screen.findByRole("button", { name: "Publish menu" }));
    await user.click(await screen.findByRole("menuitem", { name: "Publish…" }));
    expect(await screen.findByText("1 story waiting for its check")).toBeTruthy();
  });
});
