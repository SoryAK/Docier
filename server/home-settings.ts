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
    .prepare(`SELECT rest_minimum_hours AS restMinimumHours, time_format AS timeFormat FROM home_settings WHERE occupant_id = ?`)
    .get(occupantId) as { restMinimumHours: number; timeFormat: string } | undefined;
  if (!row) return DEFAULT_HOME_SETTINGS;
  return { restMinimumHours: row.restMinimumHours, timeFormat: row.timeFormat === "12h" ? "12h" : "24h" };
}

export function saveHomeSettings(
  db: DatabaseSync,
  occupantId: string,
  input: { restMinimumHours?: unknown; timeFormat?: unknown },
): HomeSettings {
  const prepared = prepareHomeSettings(input, readHomeSettings(db, occupantId));
  if (!prepared.ok) throw new HomeSettingsError(prepared.error);
  db.prepare(
    `INSERT INTO home_settings (occupant_id, rest_minimum_hours, time_format, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(occupant_id) DO UPDATE SET
       rest_minimum_hours = excluded.rest_minimum_hours,
       time_format = excluded.time_format,
       updated_at = excluded.updated_at`,
  ).run(occupantId, prepared.settings.restMinimumHours, prepared.settings.timeFormat, new Date().toISOString());
  return prepared.settings;
}
