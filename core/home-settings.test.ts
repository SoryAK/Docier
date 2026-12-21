import { describe, expect, it } from "vitest";
import { DEFAULT_HOME_SETTINGS, prepareHomeSettings } from "./home-settings";

describe("home settings", () => {
  it("accepts whole hours 0–24", () => {
    for (const hours of [0, 10, 24]) {
      expect(prepareHomeSettings({ restMinimumHours: hours }, DEFAULT_HOME_SETTINGS)).toEqual({
        ok: true,
        settings: { restMinimumHours: hours },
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
    expect(prepareHomeSettings({}, { restMinimumHours: 6 })).toEqual({
      ok: true,
      settings: { restMinimumHours: 6 },
    });
  });
});
