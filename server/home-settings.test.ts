import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { ensureOccupant } from "./occupant";
import { createPortableArchive, restorePortableArchive } from "./portability";

function install() {
  const uploads = mkdtempSync(join(tmpdir(), "docier-home-settings-"));
  const db = openDatabase(":memory:");
  const occupantId = ensureOccupant(db).id;
  const app = createApp(db, { uploadsDir: uploads });
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  return {
    send,
    backup: () => createPortableArchive(db, occupantId, uploads),
    restore: (bytes: Uint8Array) => restorePortableArchive(db, occupantId, uploads, bytes),
    close: () => {
      db.close();
      rmSync(uploads, { recursive: true, force: true });
    },
  };
}

describe("home settings", () => {
  let source: ReturnType<typeof install>;
  let target: ReturnType<typeof install>;
  beforeEach(() => {
    source = install();
    target = install();
  });
  afterEach(() => {
    source.close();
    target.close();
  });

  it("reads 10 before anything is saved", async () => {
    const read = await source.send("GET", "/api/home-settings");
    expect(read.status).toBe(200);
    expect(read.body).toEqual({ settings: { restMinimumHours: 10, timeFormat: "24h" } });
  });

  it("saves 6 and reads it back", async () => {
    const saved = await source.send("PUT", "/api/home-settings", { restMinimumHours: 6 });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ settings: { restMinimumHours: 6, timeFormat: "24h" } });
    expect((await source.send("GET", "/api/home-settings")).body).toEqual({
      settings: { restMinimumHours: 6, timeFormat: "24h" },
    });
  });

  it("refuses 25 with the message and keeps 6", async () => {
    await source.send("PUT", "/api/home-settings", { restMinimumHours: 6 });
    const refused = await source.send("PUT", "/api/home-settings", { restMinimumHours: 25 });
    expect(refused.status).toBe(400);
    expect(refused.body).toEqual({ error: "Choose whole hours from 0 to 24." });
    expect((await source.send("GET", "/api/home-settings")).body).toEqual({
      settings: { restMinimumHours: 6, timeFormat: "24h" },
    });
  });

  it("a backup carries it, and a backup without it restores as 10", async () => {
    await source.send("PUT", "/api/home-settings", { restMinimumHours: 6 });
    target.restore(source.backup());
    expect((await target.send("GET", "/api/home-settings")).body).toEqual({
      settings: { restMinimumHours: 6, timeFormat: "24h" },
    });

    // Restore adds to an install; a fresh one has no row until a backup brings one.
    const older = install();
    const fresh = install();
    try {
      fresh.restore(older.backup());
      expect((await fresh.send("GET", "/api/home-settings")).body).toEqual({
        settings: { restMinimumHours: 10, timeFormat: "24h" },
      });
    } finally {
      older.close();
      fresh.close();
    }
  });

  it("saves the 12-hour time format, refuses others, and a backup carries it", async () => {
    const saved = await source.send("PUT", "/api/home-settings", { timeFormat: "12h" });
    expect(saved.body).toEqual({ settings: { restMinimumHours: 10, timeFormat: "12h" } });
    const refused = await source.send("PUT", "/api/home-settings", { timeFormat: "am/pm" });
    expect(refused.status).toBe(400);
    expect(refused.body).toEqual({ error: "Choose 24-hour or 12-hour." });
    target.restore(source.backup());
    expect((await target.send("GET", "/api/home-settings")).body).toEqual({ settings: { restMinimumHours: 10, timeFormat: "12h" } });
  });
});
