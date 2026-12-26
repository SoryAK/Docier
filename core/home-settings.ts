import type { TimeFormat } from "./clock";

export type HomeSettings = {
  restMinimumHours: number;
  /** How clock times read across the app: "19:00" or "7 PM". */
  timeFormat: TimeFormat;
};

export type HomeSettingsError = "rest-minimum-invalid" | "time-format-invalid";

export const DEFAULT_HOME_SETTINGS: HomeSettings = { restMinimumHours: 10, timeFormat: "24h" };

/** Checks what was sent and merges it into the current settings; what wasn't sent stays. */
export function prepareHomeSettings(
  input: { restMinimumHours?: unknown; timeFormat?: unknown },
  current: HomeSettings,
): { ok: true; settings: HomeSettings } | { ok: false; error: HomeSettingsError } {
  const settings = { ...current };
  if (input.restMinimumHours !== undefined) {
    const hours = input.restMinimumHours;
    if (typeof hours !== "number" || !Number.isInteger(hours) || hours < 0 || hours > 24) {
      return { ok: false, error: "rest-minimum-invalid" };
    }
    settings.restMinimumHours = hours;
  }
  if (input.timeFormat !== undefined) {
    if (input.timeFormat !== "24h" && input.timeFormat !== "12h") return { ok: false, error: "time-format-invalid" };
    settings.timeFormat = input.timeFormat;
  }
  return { ok: true, settings };
}
