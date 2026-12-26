import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { ensureOccupant } from "./occupant";
import { createPortableArchive, restorePortableArchive } from "./portability";

function install() {
  const uploads = mkdtempSync(join(tmpdir(), "docier-step-set-asides-"));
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

describe("home step set-asides", () => {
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

  it("starts with nothing set aside", async () => {
    const read = await source.send("GET", "/api/home-step-set-asides");
    expect(read.status).toBe(200);
    expect(read.body).toEqual({ setAsides: [] });
  });

  it("sets a step aside and lists it", async () => {
    const saved = await source.send("PUT", "/api/home-step-set-asides/skills", { until: "2027-01-13" });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ setAside: { kind: "skills", until: "2027-01-13" } });
    expect((await source.send("GET", "/api/home-step-set-asides")).body).toEqual({
      setAsides: [{ kind: "skills", until: "2027-01-13" }],
    });
  });

  it("changes Not now to never", async () => {
    await source.send("PUT", "/api/home-step-set-asides/skills", { until: "2027-01-13" });
    await source.send("PUT", "/api/home-step-set-asides/skills", { until: null });
    expect((await source.send("GET", "/api/home-step-set-asides")).body).toEqual({
      setAsides: [{ kind: "skills", until: null }],
    });
  });

  it("brings a step back", async () => {
    await source.send("PUT", "/api/home-step-set-asides/skills", { until: null });
    const removed = await source.send("DELETE", "/api/home-step-set-asides/skills");
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ ok: true });
    expect((await source.send("GET", "/api/home-step-set-asides")).body).toEqual({ setAsides: [] });
  });

  it("refuses an unknown kind or a bad date", async () => {
    const unknown = await source.send("PUT", "/api/home-step-set-asides/nope", { until: null });
    expect(unknown.status).toBe(400);
    expect(unknown.body).toEqual({ error: "Choose a step and a date." });
    const bad = await source.send("PUT", "/api/home-step-set-asides/skills", { until: "soon" });
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: "Choose a step and a date." });
    expect((await source.send("GET", "/api/home-step-set-asides")).body).toEqual({ setAsides: [] });
  });

  it("comes back from a backup", async () => {
    await source.send("PUT", "/api/home-step-set-asides/skills", { until: "2027-01-13" });
    await source.send("PUT", "/api/home-step-set-asides/photo", { until: null });
    target.restore(source.backup());
    const listed = (await target.send("GET", "/api/home-step-set-asides")).body.setAsides as Array<{ kind: string }>;
    expect(listed.map((item) => item.kind).sort()).toEqual(["photo", "skills"]);
    expect(listed.find((item) => item.kind === "skills")).toEqual({ kind: "skills", until: "2027-01-13" });
  });
});
