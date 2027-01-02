import { describe, expect, it } from "vitest";
import {
  PORTABLE_FORMAT_VERSION,
  portableFormatFor,
  validatePortableManifest,
} from "./portability";

describe("portable archives", () => {
  const manifest = (formatVersion: number) => ({
    formatVersion,
    product: "Proforna",
    exportedAt: "2026-09-19T20:00:00.000Z",
    occupantId: "local",
    dataFile: "data.json",
    fileCount: 0,
    checksums: {},
  });

  it("reads the first format and the one for repeats with no end date", () => {
    expect(validatePortableManifest(manifest(1))).toMatchObject({ ok: true });
    expect(validatePortableManifest(manifest(2))).toMatchObject({ ok: true });
  });

  it("reads the format for a backup that holds Schedule events", () => {
    expect(validatePortableManifest(manifest(3))).toMatchObject({ ok: true });
  });

  it("writes format 3 for a backup with an event, so a release from before events refuses it", () => {
    expect(portableFormatFor({ schedule_events: [] })).toBe(1);
    expect(portableFormatFor({ schedule_events: [{ id: "e" }] })).toBe(3);
    expect(portableFormatFor({ schedule_events: [{ id: "e" }], role_shift_repeats: [{ series_id: "s" }] })).toBe(3);
    expect(PORTABLE_FORMAT_VERSION).toBe(5);
    const details = (dates: string[]) => [{ details_json: JSON.stringify({ payHistory: dates.map((date) => ({ date })) }) }];
    expect(portableFormatFor({ work_history_details: details(["2023-01", "2026-12"]) })).toBe(1);
    expect(portableFormatFor({ work_history_details: details(["2023-01", "2026-12-21"]) })).toBe(4);
    expect(portableFormatFor({ work_history_details: [{ details_json: "not json" }] })).toBe(1);
    // A change removed since can still come back by undo, so its kept copy counts too.
    const edit = (json: string | null) => [{ before_json: json, after_json: JSON.stringify({ payHistory: [] }) }];
    expect(portableFormatFor({ role_edits: edit(JSON.stringify({ payHistory: [{ date: "2026-12-21" }] })) })).toBe(4);
    expect(portableFormatFor({ role_edits: edit(JSON.stringify({ payHistory: [{ date: "2026-12" }] })) })).toBe(1);
    expect(portableFormatFor({ role_edits: [{ before_json: null, after_json: JSON.stringify({ payHistory: [{ date: "2026-12-21" }] }) }] })).toBe(4);
    expect(portableFormatFor({ role_edits: edit(null) })).toBe(1);
    expect(portableFormatFor({ pay_schedules: [{ id: "p" }], schedule_events: [{ id: "e" }] })).toBe(4);
  });

  it("writes the newer format only for a backup with a repeat that has no end date", () => {
    expect(portableFormatFor({})).toBe(1);
    expect(portableFormatFor({ role_shift_repeats: [] })).toBe(1);
    expect(portableFormatFor({ role_shift_repeats: [{ series_id: "s" }] })).toBe(2);
  });

  it("rejects archives from unsupported schema versions", () => {
    expect(
      validatePortableManifest({
        formatVersion: PORTABLE_FORMAT_VERSION + 1,
        product: "Proforna",
        exportedAt: "2026-09-19T20:00:00.000Z",
        occupantId: "local",
        dataFile: "data.json",
        fileCount: 0,
        checksums: {},
      }),
    ).toEqual({ ok: false, error: "format-unsupported" });
  });

  it("writes format 5 for a backup with a payday change, so a release from before them refuses it rather than leave them out", () => {
    expect(validatePortableManifest(manifest(5))).toMatchObject({ ok: true });
    expect(portableFormatFor({ pay_schedules: [{ id: "p" }], payday_changes: [] })).toBe(4);
    expect(portableFormatFor({ pay_schedules: [{ id: "p" }], payday_changes: [{ id: "c" }] })).toBe(5);
  });
});
