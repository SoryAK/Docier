export type HomeSettings = { restMinimumHours: number };

export type HomeSettingsError = "rest-minimum-invalid";

export const DEFAULT_HOME_SETTINGS: HomeSettings = { restMinimumHours: 10 };

export function prepareHomeSettings(
  input: { restMinimumHours?: unknown },
  current: HomeSettings,
): { ok: true; settings: HomeSettings } | { ok: false; error: HomeSettingsError } {
  if (input.restMinimumHours === undefined) return { ok: true, settings: { ...current } };
  const hours = input.restMinimumHours;
  if (typeof hours !== "number" || !Number.isInteger(hours) || hours < 0 || hours > 24) {
    return { ok: false, error: "rest-minimum-invalid" };
  }
  return { ok: true, settings: { restMinimumHours: hours } };
}
