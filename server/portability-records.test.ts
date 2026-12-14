import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { ensureOccupant } from "./occupant";
import { createPortableArchive, restorePortableArchive } from "./portability";
import { listResumeAsides, replaceResumeAsides, type ResumeAside } from "./resume-asides";
import { readStudyBoards, saveSharedCanvas } from "./work-map";

type Edit = { id: string; summary: string; canUndo: boolean };
type Role = { id: string; title: string; edits: Edit[]; people: Array<{ name: string; note: string; since: string }> };

/** One install of the app: its own database and uploads folder. */
function install() {
  const uploads = mkdtempSync(join(tmpdir(), "docier-records-"));
  const db = openDatabase(":memory:");
  const occupantId = ensureOccupant(db).id;
  const app = createApp(db, { uploadsDir: uploads });
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  return {
    db,
    occupantId,
    send,
    backup: () => createPortableArchive(db, occupantId, uploads),
    restore: (bytes: Uint8Array) => restorePortableArchive(db, occupantId, uploads, bytes),
    role: async (id: string) => ((await send("GET", "/api/work-map")).body.roles as Role[]).find((item) => item.id === id)!,
    revision: () =>
      (db.prepare("SELECT revision FROM canvas_library WHERE occupant_id = ?").get(occupantId) as { revision: number } | undefined)
        ?.revision ?? 0,
    close: () => {
      db.close();
      rmSync(uploads, { recursive: true, force: true });
    },
  };
}

const board = (id: string, name: string) => ({ id, name, nodes: [], groups: [] });
const aside = (title: string): ResumeAside => ({ kind: "job", title, organization: "Acme", startDate: "2019", endDate: "2020" });
const job = { kind: "job", title: "Technician", organization: "Giants Direct", startDate: "2024-06-01", isCurrent: true };

describe("records a backup brings back", () => {
  let source: ReturnType<typeof install>;
  let target: ReturnType<typeof install>;
  beforeEach(() => {
    source = install();
    target = install();
  });
  afterEach(() => {
    source.close();
    target.close();
  });

  const saveBoards = (at: typeof source, boards: ReturnType<typeof board>[]) =>
    saveSharedCanvas(at.db, at.occupantId, { boards, revision: at.revision() });
  const boardNames = (at: typeof source) => readStudyBoards(at.db, at.occupantId).map((item) => item.name);

  it("carries a role's group", async () => {
    const id = (await source.send("POST", "/api/work-map/roles", { ...job, careerGroup: "Technical" })).body.role.id as string;

    target.restore(source.backup());

    expect(((await target.role(id)) as Role & { careerGroup: string }).careerGroup).toBe("Technical");
  });

  it("restores an older backup without groups", async () => {
    const id = (await source.send("POST", "/api/work-map/roles", job)).body.role.id as string;
    // A backup from before groups: its roles have no group column at all.
    source.db.exec("ALTER TABLE work_history DROP COLUMN career_group");

    target.restore(source.backup());

    const after = (await target.role(id)) as Role & { careerGroup: string };
    expect(after.title).toBe("Technician");
    expect(after.careerGroup).toBe("");
  });

  it("brings back a job's people, and edits that can still be undone", async () => {
    const id = (await source.send("POST", "/api/work-map/roles", job)).body.role.id as string;
    await source.send("POST", `/api/work-map/roles/${id}/people`, { contact: { name: "Maria Reyes" }, note: "trained me", since: "2024-06" });
    await source.send("PUT", `/api/work-map/roles/${id}`, { ...job, title: "Lead technician" });
    const before = await source.role(id);

    target.restore(source.backup());

    const after = await target.role(id);
    expect(after.people).toMatchObject([{ name: "Maria Reyes", note: "trained me", since: "2024-06" }]);
    expect(after.edits).toEqual(before.edits);
    const edit = after.edits.find((item) => item.canUndo)!;
    expect((await target.send("POST", `/api/work-map/roles/${id}/edits/${edit.id}/undo`)).status).toBe(200);
    expect((await target.role(id)).title).toBe("Technician");
  });

  it("brings Canvas boards back to a new install", () => {
    saveBoards(source, [board("a", "Hinge story"), board("b", "Ideas")]);
    target.restore(source.backup());
    expect(boardNames(target)).toEqual(["Hinge story", "Ideas"]);
  });

  it("keeps boards made since the backup, and takes the backup's copy of the rest", () => {
    saveBoards(source, [board("a", "Hinge story")]);
    const backup = source.backup();
    saveBoards(source, [board("a", "Hinge story, changed"), board("c", "Made later")]);
    const openPage = source.revision();

    source.restore(backup);

    expect(boardNames(source)).toEqual(["Hinge story", "Made later"]);
    // A Canvas page left open from before the restore can't save over it, and is told why.
    expect(() => saveSharedCanvas(source.db, source.occupantId, { boards: [], revision: openPage })).toThrow("restored");
  });

  it("refuses a page's save made before the restore, but takes saves made after it", async () => {
    saveBoards(source, [board("a", "Hinge story")]);
    const backup = source.backup();
    const openPage = source.revision();
    source.restore(backup);

    const stale = await source.send("PUT", "/api/work-map/canvas", { boards: [], revision: openPage, roleRevisions: {} });
    expect(stale).toEqual({ status: 409, body: { error: "restored" } });
    expect(boardNames(source)).toEqual(["Hinge story"]);

    // Caught up on the revision, but still the window that started before the restore.
    const caughtUp = await source.send("PUT", "/api/work-map/canvas", {
      boards: [],
      revision: source.revision(),
      basedOn: openPage,
      roleRevisions: {},
    });
    expect(caughtUp).toEqual({ status: 409, body: { error: "restored" } });

    saveBoards(source, [board("a", "Hinge story, after")]);
    expect(boardNames(source)).toEqual(["Hinge story, after"]);
  });

  it("keeps the boards here when the backup has none", () => {
    saveBoards(target, [board("c", "Mine")]);
    target.restore(source.backup());
    saveBoards(source, []);
    target.restore(source.backup());
    expect(boardNames(target)).toEqual(["Mine"]);
  });

  it("brings back set-aside resume entries without doubling them", () => {
    replaceResumeAsides(source.db, source.occupantId, [aside("Cashier"), aside("Driver")]);
    const backup = source.backup();
    target.restore(backup);
    expect(listResumeAsides(target.db, target.occupantId)).toEqual([aside("Cashier"), aside("Driver")]);

    // Every save gives the entries new ids, so the same entry can come back under another one.
    replaceResumeAsides(source.db, source.occupantId, [aside("Cashier"), aside("Painter")]);
    source.restore(backup);
    expect(listResumeAsides(source.db, source.occupantId).map((item) => item.title).sort()).toEqual(["Cashier", "Driver", "Painter"]);
  });

  it("brings back what was already imported, and finishes facts left waiting", async () => {
    const id = (await source.send("POST", "/api/work-map/roles", job)).body.role.id as string;
    const now = "2026-12-01T00:00:00.000Z";
    source.db
      .prepare("INSERT INTO resume_import_markers (occupant_id, evidence_id, item_key, work_history_id, created_at) VALUES (?, 'e1', 'job-key', ?, ?)")
      .run(source.occupantId, id, now);
    source.db
      .prepare("INSERT INTO import_fact_pending (occupant_id, work_history_id, evidence_id, created_at) VALUES (?, ?, 'e1', ?)")
      .run(source.occupantId, id, now);

    target.restore(source.backup());

    const rows = (table: string) =>
      target.db.prepare(`SELECT evidence_id, work_history_id FROM ${table} WHERE occupant_id = ?`).all(target.occupantId).map((row) => ({ ...row }));
    expect(rows("resume_import_markers")).toEqual([{ evidence_id: "e1", work_history_id: id }]);
    expect(rows("import_fact_pending")).toEqual([{ evidence_id: "e1", work_history_id: id }]);
    expect((await target.send("GET", "/api/memory")).status).toBe(200);
    expect(rows("import_fact_pending")).toEqual([]);
  });
});
