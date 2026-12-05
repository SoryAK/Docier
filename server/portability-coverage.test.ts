import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { openDatabase } from "./db";
import { ensureOccupant } from "./occupant";
import { createPortableArchive, restoreOrder } from "./portability";

/**
 * Tables an occupant owns that the backup leaves out on purpose. Each needs a
 * reason. A new table goes into the backup unless it belongs here.
 * See docs/audit.md, "Keep and leave".
 */
const LEFT_OUT_ON_PURPOSE: Record<string, string> = {
  occupants: "The occupant row itself; restore writes into the current occupant.",
  gmail_accounts: "Holds sign-in secrets; reconnect after a restore.",
  integration_accounts: "Holds sign-in secrets; reconnect after a restore.",
};

/**
 * Tables that should be in the backup and aren't yet. Each is a gap to close,
 * not a choice; take a table off this list when export and restore carry it.
 */
const NOT_YET_IN_BACKUP: Record<string, string> = {
  canvas_library: "Canvas boards.",
  role_contacts: "People linked to a job.",
  role_edits: "A job's edit history and undo.",
  resume_set_asides: "Resume entries set aside during review.",
  resume_import_markers: "Which resume items were already imported.",
  import_fact_pending: "Imported facts waiting to be applied.",
};

function occupantTables(): string[] {
  const db = openDatabase(":memory:");
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>;
  return tables
    .map((table) => table.name)
    .filter(
      (name) =>
        name === "occupants" ||
        (db.prepare(`PRAGMA table_info(${name})`).all() as Array<{ name: string }>).some(
          (column) => column.name === "occupant_id",
        ),
    )
    .sort();
}

function exportedTables(): string[] {
  const uploads = mkdtempSync(join(tmpdir(), "docier-coverage-"));
  try {
    const db = openDatabase(":memory:");
    const occupant = ensureOccupant(db);
    const files = unzipSync(createPortableArchive(db, occupant.id, uploads));
    const data = JSON.parse(strFromU8(files["data.json"]!)) as { tables: Record<string, unknown> };
    return Object.keys(data.tables).sort();
  } finally {
    rmSync(uploads, { recursive: true, force: true });
  }
}

describe("backup coverage", () => {
  it("puts every table an occupant owns in the backup, or names why not", () => {
    const exported = new Set(exportedTables());
    const unaccounted = occupantTables().filter(
      (name) => !exported.has(name) && !(name in LEFT_OUT_ON_PURPOSE) && !(name in NOT_YET_IN_BACKUP),
    );
    expect(unaccounted).toEqual([]);
  });

  it("restores every table it exports", () => {
    const restored = new Set<string>(restoreOrder);
    expect(exportedTables().filter((name) => !restored.has(name))).toEqual([]);
  });

  it("keeps the lists honest: nothing listed is already backed up or gone", () => {
    const exported = new Set(exportedTables());
    const owned = new Set(occupantTables());
    const listed = [...Object.keys(LEFT_OUT_ON_PURPOSE), ...Object.keys(NOT_YET_IN_BACKUP)];
    expect(listed.filter((name) => exported.has(name) || !owned.has(name))).toEqual([]);
  });
});
