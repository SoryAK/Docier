import { describe, expect, it } from "vitest";
import { clock, clockRange, hour12 } from "./clock";

describe("clock times", () => {
  it("leaves 24-hour times as they are", () => {
    expect(clock("19:00", "24h")).toBe("19:00");
    expect(clock("07:30", "24h")).toBe("07:30");
    expect(clockRange("19:00", "07:00", "24h")).toBe("19:00–07:00");
  });

  it("writes 12-hour times with AM or PM, leaving out :00", () => {
    expect(clock("19:00", "12h")).toBe("7 PM");
    expect(clock("07:30", "12h")).toBe("7:30 AM");
    expect(clock("00:00", "12h")).toBe("12 AM");
    expect(clock("12:00", "12h")).toBe("12 PM");
    expect(clock("12:15", "12h")).toBe("12:15 PM");
    expect(clockRange("19:00", "07:00", "12h")).toBe("7 PM–7 AM");
  });

  it("leaves what isn't a time alone", () => {
    expect(clock("", "12h")).toBe("");
    expect(clock("Due", "12h")).toBe("Due");
  });

  it("says whether dates and times written by the browser use AM and PM", () => {
    expect(hour12("12h")).toBe(true);
    expect(hour12("24h")).toBe(false);
  });
});
