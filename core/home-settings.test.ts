import { describe, expect, it } from "vitest";
import { DEFAULT_HOME_SETTINGS, prepareHomeSettings } from "./home-settings";

describe("home settings", () => {
  it("accepts whole hours 0–24", () => {
    for (const hours of [0, 10, 24]) {
      expect(prepareHomeSettings({ restMinimumHours: hours }, DEFAULT_HOME_SETTINGS)).toEqual({
        ok: true,
        settings: { restMinimumHours: hours, timeFormat: "24h" },
      });
    }
  });

  it("refuses others", () => {
    for (const bad of [25, -1, 1.5, "10", null]) {
      expect(prepareHomeSettings({ restMinimumHours: bad }, DEFAULT_HOME_SETTINGS)).toEqual({
        ok: false,
        error: "rest-minimum-invalid",
      });
    }
  });

  it("keeps current when missing", () => {
    expect(prepareHomeSettings({}, { restMinimumHours: 6, timeFormat: "12h" })).toEqual({
      ok: true,
      settings: { restMinimumHours: 6, timeFormat: "12h" },
    });
  });

  it("takes a 24-hour or 12-hour time format, keeping the rest", () => {
    expect(prepareHomeSettings({ timeFormat: "12h" }, { restMinimumHours: 6, timeFormat: "24h" })).toEqual({
      ok: true,
      settings: { restMinimumHours: 6, timeFormat: "12h" },
    });
    expect(prepareHomeSettings({ restMinimumHours: 8 }, { restMinimumHours: 6, timeFormat: "12h" })).toEqual({
      ok: true,
      settings: { restMinimumHours: 8, timeFormat: "12h" },
    });
    for (const bad of ["am/pm", 12, null]) {
      expect(prepareHomeSettings({ timeFormat: bad }, DEFAULT_HOME_SETTINGS)).toEqual({ ok: false, error: "time-format-invalid" });
    }
  });
});
