import type { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_HOME_SETTINGS,
  prepareHomeSettings,
  type HomeSettings,
  type HomeSettingsError as HomeSettingsErrorCode,
} from "../core/home-settings";

export class HomeSettingsError extends Error {
  readonly code: HomeSettingsErrorCode;
  constructor(code: HomeSettingsErrorCode) {
    super(code);
    this.code = code;
  }
}

export function readHomeSettings(db: DatabaseSync, occupantId: string): HomeSettings {
  const row = db
    .prepare(`SELECT rest_minimum_hours AS restMinimumHours FROM home_settings WHERE occupant_id = ?`)
    .get(occupantId) as { restMinimumHours: number } | undefined;
  if (!row) return DEFAULT_HOME_SETTINGS;
  return { restMinimumHours: row.restMinimumHours };
}

export function saveHomeSettings(
  db: DatabaseSync,
  occupantId: string,
  input: { restMinimumHours?: unknown },
): HomeSettings {
  const prepared = prepareHomeSettings(input, readHomeSettings(db, occupantId));
  if (!prepared.ok) throw new HomeSettingsError(prepared.error);
  db.prepare(
    `INSERT INTO home_settings (occupant_id, rest_minimum_hours, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(occupant_id) DO UPDATE SET
       rest_minimum_hours = excluded.rest_minimum_hours,
       updated_at = excluded.updated_at`,
  ).run(occupantId, prepared.settings.restMinimumHours, new Date().toISOString());
  return prepared.settings;
}
