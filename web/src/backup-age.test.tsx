import { describe, expect, it } from "vitest";
import { backupAge } from "./backup-age";

describe("backup age in the status bar", () => {
  const now = new Date(2026, 11, 9, 15, 0);
  const daysBack = (days: number) => new Date(2026, 11, 9 - days, 10, 0);

  it("says never with no backup", () => {
    expect(backupAge(null, now)).toBe("never");
  });

  it("counts calendar days, then weeks, then months", () => {
    expect(backupAge(daysBack(0), now)).toBe("today");
    expect(backupAge(daysBack(1), now)).toBe("yesterday");
    expect(backupAge(daysBack(5), now)).toBe("5 days ago");
    expect(backupAge(daysBack(21), now)).toBe("3 weeks ago");
    expect(backupAge(daysBack(120), now)).toBe("4 months ago");
  });
});
