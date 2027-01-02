import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { RoleHistoryCard, type HistoryTarget } from "./RoleHistoryCard";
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

async function readRole(id: string) {
  const roles = ((await (await fetch("/api/work-map")).json()) as { roles: WorkMapRole[] }).roles;
  return roles.find((item) => item.id === id)!;
}

/** The card as a job's page holds it: a save reads the job again. */
function Card({
  first,
  onSelect = () => {},
  openRequest = null,
  reread = readRole,
  refreshKey,
}: {
  first: WorkMapRole;
  onSelect?: (target: HistoryTarget) => void;
  openRequest?: { id: string; nonce: number } | null;
  /** How the page reads the job again after a save. */
  reread?: (id: string) => Promise<WorkMapRole>;
  refreshKey?: unknown;
}) {
  const [role, setRole] = useState(first);
  return (
    <RoleHistoryCard
      role={role}
      onSaved={() => void reread(role.id).then(setRole, () => {})}
      onSelect={onSelect}
      openRequest={openRequest}
      refreshKey={refreshKey}
    />
  );
}

/** Adds a note through the card and waits until the card takes another. */
async function addNote(user: ReturnType<typeof userEvent.setup>, text: string) {
  const input = within(card()).getByLabelText<HTMLInputElement>("New note");
  await user.type(input, text);
  await user.click(within(card()).getByRole("button", { name: "Add" }));
  await waitFor(() => expect(input.value).toBe(""));
  await waitFor(() => expect(input.disabled).toBe(false));
}

async function job(change?: (id: string) => Promise<void>) {
  const id = await server.addRole("Giants Direct");
  if (change) await change(id);
  return readRole(id);
}

const card = () => screen.getByRole("heading", { level: 2, name: "History" }).closest("section")!;
const entryWindow = () => document.querySelector<HTMLDialogElement>("dialog.role-history-window")!;

describe("a job's History card", () => {
  it("adds a note, opens it with the fields it was added with, and changes it into a milestone", async () => {
    const user = userEvent.setup();
    render(<Card first={await job()} />);
    await user.type(within(card()).getByLabelText("New note"), "Asked about days");
    await user.click(within(card()).getByRole("button", { name: "Add" }));
    const row = await within(card()).findByRole("button", { name: "Asked about days" });

    await user.click(row);
    const dialog = entryWindow();
    expect(dialog.open).toBe(true);
    expect(within(dialog).getByRole("radio", { name: "Note" }).getAttribute("aria-checked")).toBe("true");
    const text = within(dialog).getByLabelText("Text");
    await user.clear(text);
    await user.type(text, "Moved to days");
    await user.click(within(dialog).getByRole("radio", { name: "Milestone" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(dialog.open).toBe(false));
    const saved = await within(card()).findByRole("button", { name: "Moved to days" });
    expect(saved.closest("li")!.textContent).toContain("Milestone");
  });

  it("keeps a note's saved detail when only its title is changed", async () => {
    const user = userEvent.setup();
    const role = await job(async (id) => {
      await fetch(`/api/work-map/roles/${id}/details`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes: [{ id: "n1", date: "2026-12-15", title: "Asked about days", detail: "Manager said after the holidays", isPublic: false }] }),
      });
    });
    render(<Card first={role} />);
    await user.click(within(card()).getByRole("button", { name: "Asked about days" }));
    const dialog = entryWindow();
    const text = within(dialog).getByLabelText("Text");
    await user.clear(text);
    await user.type(text, "Asked about day shifts");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(dialog.open).toBe(false));

    const note = (await readRole(role.id)).details.notes.find((item) => item.id === "n1")!;
    expect(note.title).toBe("Asked about day shifts");
    expect(note.detail).toBe("Manager said after the holidays");
  });

  it("keeps a note just added when another is added before the job is read again", async () => {
    const user = userEvent.setup();
    const role = await job(async (id) => {
      await fetch(`/api/work-map/roles/${id}/details`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes: [{ id: "a", date: "2026-12-15", title: "A", detail: "", isPublic: false }] }),
      });
    });
    // The job is read again only once the test lets it.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    render(<Card first={role} reread={(id) => held.then(() => readRole(id))} />);
    await addNote(user, "B");
    await addNote(user, "C");

    expect((await readRole(role.id)).details.notes.map((note) => note.title)).toEqual(["A", "B", "C"]);
    release();
    expect(await within(card()).findByRole("button", { name: "C" })).toBeTruthy();
  });

  it("keeps the notes just saved as the base when reading the job again fails", async () => {
    const user = userEvent.setup();
    const role = await job();
    render(<Card first={role} reread={() => Promise.reject(new Error("offline"))} />);
    await addNote(user, "B");
    await addNote(user, "C");

    expect((await readRole(role.id)).details.notes.map((note) => note.title)).toEqual(["B", "C"]);
  });

  it("keeps a note just saved as the base when the job, read before the save landed, arrives during it", async () => {
    const user = userEvent.setup();
    const role = await job(async (id) => {
      await fetch(`/api/work-map/roles/${id}/details`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes: [{ id: "a", date: "2026-12-15", title: "A", detail: "", isPublic: false }] }),
      });
    });
    // The page shows whatever role it was last given; reading the job after a save fails.
    const Live = ({ shown }: { shown: WorkMapRole }) => <RoleHistoryCard role={shown} onSaved={() => {}} onSelect={() => {}} />;
    const { rerender } = render(<Live shown={role} />);
    // The first save waits until the test lets it through.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const inner = globalThis.fetch;
    let held = false;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!held && init?.method === "PUT" && String(input).endsWith("/details")) {
        held = true;
        await gate;
      }
      return inner(input, init);
    }) as typeof fetch;
    const input = within(card()).getByLabelText<HTMLInputElement>("New note");
    await user.type(input, "B");
    await user.click(within(card()).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(held).toBe(true));
    // A refresh read the job before the save landed: the same notes, in a new role object.
    rerender(<Live shown={structuredClone(role)} />);
    release();
    await waitFor(() => expect(input.value).toBe(""));
    await waitFor(() => expect(input.disabled).toBe(false));
    await addNote(user, "C");

    expect((await readRole(role.id)).details.notes.map((note) => note.title)).toEqual(["A", "B", "C"]);
  });

  it("keeps a note another tab added after this one's save, when the next note is added", async () => {
    const user = userEvent.setup();
    const role = await job(async (id) => {
      await fetch(`/api/work-map/roles/${id}/details`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes: [{ id: "a", date: "2026-12-15", title: "A", detail: "", isPublic: false }] }),
      });
    });
    // The page's own read after a save fails; it is refreshed later, as when the window regains focus.
    const Live = ({ shown }: { shown: WorkMapRole }) => <RoleHistoryCard role={shown} onSaved={() => {}} onSelect={() => {}} />;
    const { rerender } = render(<Live shown={role} />);
    await addNote(user, "B");
    // Another tab adds C.
    const afterB = await readRole(role.id);
    await fetch(`/api/work-map/roles/${role.id}/details`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ notes: [...afterB.details.notes, { date: "2026-12-16", title: "C", detail: "", isPublic: false }] }),
    });
    rerender(<Live shown={await readRole(role.id)} />);
    expect(within(card()).getByRole("button", { name: "C" })).toBeTruthy();
    await addNote(user, "D");

    expect((await readRole(role.id)).details.notes.map((note) => note.title)).toEqual(["A", "B", "C", "D"]);
  });

  it("lets a note saved without a readable reply be changed and removed once the job is read again", async () => {
    const user = userEvent.setup();
    const role = await job();
    // The save lands, but its reply can't be read.
    const inner = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await inner(input, init);
      if (init?.method === "PUT" && String(input).endsWith("/details")) return new Response("{\"det", { status: 200 });
      return response;
    }) as typeof fetch;
    render(<Card first={role} />);
    await addNote(user, "B");
    globalThis.fetch = inner;

    await user.click(await within(card()).findByRole("button", { name: "B" }));
    const dialog = entryWindow();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Remove" })).toBeTruthy();
    expect((await readRole(role.id)).details.notes.map((note) => note.title)).toEqual(["B"]);
  });

  describe("after undoing an older change, while the notes just saved haven't been read back", () => {
    async function setUp() {
      const user = userEvent.setup();
      const role = await job(async (id) => {
        const current = await readRole(id);
        await fetch(`/api/work-map/roles/${id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...current, title: "Lead technician" }),
        });
        await fetch(`/api/work-map/roles/${id}/details`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ notes: [{ id: "a", date: "2026-12-15", title: "A", detail: "", isPublic: false }] }),
        });
      });
      render(<Card first={role} reread={() => Promise.reject(new Error("offline"))} />);
      await addNote(user, "B");
      return { user, role };
    }
    async function undoTitle(user: ReturnType<typeof userEvent.setup>) {
      await user.click(within(card()).getByRole("button", { name: /Changed the title to Lead technician/ }));
      await user.click(within(entryWindow()).getByRole("button", { name: "Undo this save" }));
    }
    const notes = async (id: string) => (await readRole(id)).details.notes.map((note) => note.title);

    it("keeps them as the base when the undo can't reach the app", async () => {
      const { user, role } = await setUp();
      server.failWhen((method, path) => method === "POST" && path.endsWith("/undo"));
      await undoTitle(user);
      expect(await within(entryWindow()).findByText(/could not be undone/)).toBeTruthy();
      server.failWhen(null);
      act(() => entryWindow().close());
      await addNote(user, "C");
      expect(await notes(role.id)).toEqual(["A", "B", "C"]);
    });

    it("writes no list until the job is read again after the undo, and then builds on it", async () => {
      const { user, role } = await setUp();
      server.failWhen((method, path) => method === "GET" && path === "/api/work-map");
      await undoTitle(user);
      expect(await within(entryWindow()).findByText(/undone, but this job couldn.t be read again/)).toBeTruthy();
      act(() => entryWindow().close());
      const input = within(card()).getByLabelText<HTMLInputElement>("New note");
      await user.type(input, "C");
      await user.click(within(card()).getByRole("button", { name: "Add" }));
      expect(await within(card()).findByRole("alert")).toBeTruthy();
      server.failWhen(null);
      expect(await notes(role.id)).toEqual(["A", "B"]);

      await user.click(within(card()).getByRole("button", { name: "Add" }));
      await waitFor(() => expect(input.value).toBe(""));
      expect(await notes(role.id)).toEqual(["A", "B", "C"]);
    });
  });

  it("removes a note from its window", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const role = await job(async (id) => {
      await fetch(`/api/work-map/roles/${id}/details`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes: [{ id: "n1", date: "2026-12-15", title: "Asked about days", detail: "", isPublic: false }] }),
      });
    });
    render(<Card first={role} />);
    await user.click(within(card()).getByRole("button", { name: "Asked about days" }));
    await user.click(within(entryWindow()).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(within(card()).queryByRole("button", { name: "Asked about days" })).toBeNull());
  });

  it("shows a change under All, with what each field was and is now, and undoes it from its window", async () => {
    const user = userEvent.setup();
    const role = await job(async (id) => {
      const current = await readRole(id);
      await fetch(`/api/work-map/roles/${id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...current, title: "Lead technician" }),
      });
    });
    render(<Card first={role} />);
    const row = within(card()).getByRole("button", { name: /Changed the title to Lead technician/ });
    expect(row.closest("li")!.textContent).toContain("Change");
    // Undo isn't on the row: it lives in the change's own window.
    expect(within(card()).queryByRole("button", { name: /Undo/ })).toBeNull();

    await user.click(row);
    const dialog = entryWindow();
    const cells = within(dialog).getAllByRole("cell").map((cell) => cell.textContent);
    expect(within(dialog).getByRole("rowheader", { name: "Title" })).toBeTruthy();
    expect(cells).toContain("Lead technician");
    await user.click(within(dialog).getByRole("button", { name: "Undo this save" }));
    expect(await within(dialog).findByText("This change was undone.")).toBeTruthy();
    expect((await readRole(role.id)).title).not.toBe("Lead technician");
  });

  it("says a change that only touched a note was undone, after undoing it from Changes", async () => {
    const user = userEvent.setup();
    const role = await job(async (id) => {
      await fetch(`/api/work-map/roles/${id}/details`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes: [{ id: "n1", date: "2026-12-15", title: "Asked about days", detail: "", isPublic: false }] }),
      });
    });
    const edit = role.edits!.find((item) => item.keys?.length && item.keys.every((key) => key === "notes"))!;
    render(<Card first={role} />);
    await user.selectOptions(within(card()).getByRole("combobox", { name: "Show" }), "edit");
    await user.click(within(card()).getByRole("button", { name: edit.summary }));
    const dialog = entryWindow();
    await user.click(within(dialog).getByRole("button", { name: "Undo this save" }));
    expect(await within(dialog).findByText("This change was undone.")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Undo this save" })).toBeNull();
  });

  it("opens a change that only touched a note when it's picked elsewhere", async () => {
    const role = await job(async (id) => {
      await fetch(`/api/work-map/roles/${id}/details`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes: [{ id: "n1", date: "2026-12-15", title: "Asked about days", detail: "", isPublic: false }] }),
      });
    });
    const edit = role.edits!.find((item) => item.keys?.length && item.keys.every((key) => key === "notes"))!;
    render(<Card first={role} openRequest={{ id: edit.id, nonce: 1 }} />);
    expect(entryWindow().open).toBe(true);
    expect(within(entryWindow()).getByRole("button", { name: "Undo this save" })).toBeTruthy();
  });

  it("opens an achievement in Achievements", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const role = await job();
    render(<Card first={{ ...role, achievements: ["Cut robot downtime"], achievementIds: ["a1"], achievementDates: ["2025-02"] }} onSelect={onSelect} />);
    await user.click(within(card()).getByRole("button", { name: "Cut robot downtime" }));
    await user.click(within(entryWindow()).getByRole("button", { name: "Open in Achievements" }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "achievement", id: "a1" });
    expect(entryWindow().open).toBe(false);
  });

  it("opens an entry picked elsewhere", async () => {
    const role = await job(async (id) => {
      await fetch(`/api/work-map/roles/${id}/details`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ milestones: [{ id: "m1", date: "2025-03", title: "Moved to night lead", detail: "", isPublic: true }] }),
      });
    });
    render(<Card first={role} openRequest={{ id: "m1", nonce: 1 }} />);
    expect(entryWindow().open).toBe(true);
    expect((within(entryWindow()).getByLabelText("Text") as HTMLTextAreaElement).value).toBe("Moved to night lead");
  });

  it("opens an entry picked elsewhere that has no date, like a search hit for an older milestone", async () => {
    const role = await job(async (id) => {
      await fetch(`/api/work-map/roles/${id}/details`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ milestones: [{ id: "m0", date: "", title: "Trained the new hires", detail: "", isPublic: true }] }),
      });
    });
    render(<Card first={role} openRequest={{ id: "m0", nonce: 1 }} />);
    expect(entryWindow().open).toBe(true);
    expect((within(entryWindow()).getByLabelText("Text") as HTMLTextAreaElement).value).toBe("Trained the new hires");
  });

  it("says what to do when a job has nothing yet", async () => {
    const role = await job();
    render(<Card first={{ ...role, startDate: "", isCurrent: false, edits: [] }} />);
    expect(within(card()).getByText("Nothing here yet")).toBeTruthy();
  });

  it("leads a current job with what's live now", async () => {
    const role = await job();
    render(<Card first={{ ...role, isCurrent: true, details: { ...role.details, summary: "Night shift team lead" } }} />);
    const now = within(card()).getByRole("button", { name: "Night shift team lead" });
    expect(now.closest("section")!.querySelector("b")!.textContent).toBe("Now");
  });

  it("shows a current job's next shift under Now, and opens its shifts", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const created = await fetch("/api/work-map/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "job", title: "Technician", organization: "Sharp Packaging", startDate: "2023-01-01", isCurrent: true }),
    });
    const id = ((await created.json()) as { role: { id: string } }).role.id;
    const t = new Date();
    t.setDate(t.getDate() + 1);
    const tomorrow = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
    await fetch(`/api/roles/${id}/shifts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ day: tomorrow, start: "19:00", end: "07:00", name: "Night", note: "" }),
    });
    render(<Card first={await readRole(id)} onSelect={onSelect} />);
    const row = await within(card()).findByRole("button", { name: /^Night, tomorrow 19:00–07:00 · in / });
    expect(row.closest("li")!.textContent).toContain("Next shift");
    await user.click(row);
    await user.click(within(entryWindow()).getByRole("button", { name: "Open shifts" }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "shifts", id: `${id}:shift` });
  });

  it("reads the shifts again when the page is refreshed, for the same job", async () => {
    const created = await fetch("/api/work-map/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "job", title: "Technician", organization: "Sharp Packaging", startDate: "2023-01-01", isCurrent: true }),
    });
    const id = ((await created.json()) as { role: { id: string } }).role.id;
    const role = await readRole(id);
    const shiftsRead = vi.spyOn(globalThis, "fetch");
    const { rerender } = render(<Card first={role} refreshKey={1} />);
    await waitFor(() => expect(shiftsRead.mock.calls.filter(([input]) => input === "/api/shifts")).toHaveLength(1));
    shiftsRead.mockRestore();
    const t = new Date();
    t.setDate(t.getDate() + 1);
    const tomorrow = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
    await fetch(`/api/roles/${id}/shifts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ day: tomorrow, start: "19:00", end: "07:00", name: "Night", note: "" }),
    });
    expect(within(card()).queryByText("Next shift")).toBeNull();

    rerender(<Card first={role} refreshKey={2} />);
    expect(await within(card()).findByRole("button", { name: /^Night, tomorrow 19:00–07:00 · in / })).toBeTruthy();
  });

  it("keeps the shift line in time while the page stays open", async () => {
    const created = await fetch("/api/work-map/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "job", title: "Technician", organization: "Sharp Packaging", startDate: "2023-01-01", isCurrent: true }),
    });
    const id = ((await created.json()) as { role: { id: string } }).role.id;
    await fetch(`/api/roles/${id}/shifts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ day: "2026-12-14", start: "19:00", end: "07:00", name: "Night", note: "" }),
    });
    const role = await readRole(id);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      vi.setSystemTime(new Date(2026, 11, 14, 18, 58));
      render(<Card first={role} />);
      expect(await within(card()).findByRole("button", { name: "Night, today 19:00–07:00 · in 2 m" })).toBeTruthy();
      await act(async () => {
        vi.advanceTimersByTime(3 * 60_000);
      });
      const running = within(card()).getByRole("button", { name: "Night until 07:00" });
      expect(running.closest("li")!.textContent).toContain("On shift");
    } finally {
      vi.useRealTimers();
    }
  });
});
