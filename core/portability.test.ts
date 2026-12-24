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

  it("writes the newer format only for a backup with a repeat that has no end date", () => {
    expect(portableFormatFor({})).toBe(1);
    expect(portableFormatFor({ role_shift_repeats: [] })).toBe(1);
    expect(portableFormatFor({ role_shift_repeats: [{ series_id: "s" }] })).toBe(PORTABLE_FORMAT_VERSION);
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
});
