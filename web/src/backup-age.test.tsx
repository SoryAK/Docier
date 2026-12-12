import { afterEach, describe, expect, it, vi } from "vitest";
import { backupAge, exportBackup } from "./backup-age";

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

describe("exporting a backup", () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("records the time only once the archive has arrived", async () => {
    URL.createObjectURL ??= () => "";
    URL.revokeObjectURL ??= () => {};
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:backup");
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const refused = vi.fn(async () => new Response(JSON.stringify({ error: "too-large" }), { status: 413 }));
    expect(await exportBackup(refused as unknown as typeof fetch)).toBe(false);
    expect(window.localStorage.getItem("docier:last-backup")).toBeNull();
    const made = vi.fn(async () => new Response(new Blob(["zip"]), { status: 200 }));
    expect(await exportBackup(made as unknown as typeof fetch)).toBe(true);
    expect(window.localStorage.getItem("docier:last-backup")).not.toBeNull();
  });
});
