import type { DatabaseSync } from "node:sqlite";
import { prepareStepSetAside, type HomeStepSetAside, type HomeNextStepKind } from "../core/home-next-steps";

export class HomeStepSetAsideError extends Error {
  readonly code: "step-kind-invalid" | "until-invalid";
  constructor(code: "step-kind-invalid" | "until-invalid") {
    super(code);
    this.code = code;
  }
}

export function readStepSetAsides(db: DatabaseSync, occupantId: string): HomeStepSetAside[] {
  const rows = db
    .prepare(`SELECT step_kind AS kind, until FROM home_step_set_asides WHERE occupant_id = ? ORDER BY created_at, step_kind`)
    .all(occupantId) as Array<{ kind: HomeNextStepKind; until: string | null }>;
  return rows.map((row) => ({ kind: row.kind, until: row.until }));
}

export function saveStepSetAside(db: DatabaseSync, occupantId: string, kind: unknown, until: unknown): HomeStepSetAside {
  const prepared = prepareStepSetAside(kind, until);
  if (!prepared.ok) throw new HomeStepSetAsideError(prepared.error);
  db.prepare(
    `INSERT INTO home_step_set_asides (occupant_id, step_kind, until, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(occupant_id, step_kind) DO UPDATE SET until = excluded.until`,
  ).run(occupantId, prepared.value.kind, prepared.value.until, new Date().toISOString());
  return prepared.value;
}

export function removeStepSetAside(db: DatabaseSync, occupantId: string, kind: string): void {
  db.prepare(`DELETE FROM home_step_set_asides WHERE occupant_id = ? AND step_kind = ?`).run(occupantId, kind);
}
