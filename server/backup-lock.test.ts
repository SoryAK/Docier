import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { isLockedBackup, lockBackup, unlockBackup } from "./backup-lock";
import { openDatabase } from "./db";
import { PortabilityError } from "./portability";

const PASSWORD = "harbor lantern 42";

describe("locking a backup", () => {
  it("opens with its password and gives back the same bytes", () => {
    const zip = new TextEncoder().encode("PK pretend archive");
    const locked = lockBackup(zip, PASSWORD);
    expect(isLockedBackup(locked)).toBe(true);
    expect(isLockedBackup(zip)).toBe(false);
    expect(Buffer.from(locked).includes(Buffer.from("pretend archive"))).toBe(false);
    expect(Buffer.from(unlockBackup(locked, PASSWORD)).toString()).toBe("PK pretend archive");
  });

  it("refuses a wrong password, a missing one, and a changed file", () => {
    const locked = lockBackup(new TextEncoder().encode("PK archive"), PASSWORD);
    const code = (run: () => unknown) => {
      try {
        run();
      } catch (error) {
        return (error as PortabilityError).code;
      }
      return "opened";
    };
    expect(code(() => unlockBackup(locked, "wrong password"))).toBe("password-wrong");
    expect(code(() => unlockBackup(locked, ""))).toBe("password-required");
    const changed = locked.slice();
    changed[changed.length - 1] ^= 1;
    expect(code(() => unlockBackup(changed, PASSWORD))).toBe("password-wrong");
    expect(code(() => unlockBackup(locked.slice(0, 20), PASSWORD))).toBe("archive-invalid");
  });

  it("uses a new salt every time, so the same backup never locks the same way twice", () => {
    const zip = new TextEncoder().encode("PK archive");
    expect(Buffer.from(lockBackup(zip, PASSWORD)).equals(Buffer.from(lockBackup(zip, PASSWORD)))).toBe(false);
  });
});

describe("protected backups through the app", () => {
  let dirs: string[] = [];
  const app = () => {
    const dir = mkdtempSync(join(tmpdir(), "docier-lock-"));
    dirs.push(dir);
    return createApp(openDatabase(":memory:"), { uploadsDir: dir });
  };
  beforeEach(() => {
    dirs = [];
  });
  afterEach(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  const restore = (target: ReturnType<typeof app>, bytes: ArrayBuffer, password?: string) => {
    const form = new FormData();
    form.set("archive", new File([bytes], "docier-backup.zip"));
    if (password !== undefined) form.set("password", password);
    return target.request("/api/portability/restore", { method: "POST", body: form });
  };

  it("exports a protected backup that restores only with its password", async () => {
    const source = app();
    await source.request("/api/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fullName: "Avery Lee" }),
    });
    const exported = await source.request("/api/portability/export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: PASSWORD }),
    });
    expect(exported.status).toBe(200);
    // Its own ending, so nobody tries to open it as a zip.
    expect(exported.headers.get("content-disposition")).toContain('filename="docier-backup.docier"');
    const bytes = await exported.arrayBuffer();
    expect(isLockedBackup(new Uint8Array(bytes))).toBe(true);
    expect(Buffer.from(bytes).includes(Buffer.from("Avery Lee"))).toBe(false);

    const target = app();
    const none = await restore(target, bytes);
    expect(none.status).toBe(400);
    expect(await none.json()).toEqual({ error: "password-required" });
    const wrong = await restore(target, bytes, "not the password");
    expect(await wrong.json()).toEqual({ error: "password-wrong" });
    expect(((await (await target.request("/api/me")).json()) as { profile: { fullName: string } }).profile.fullName).toBe("");

    const right = await restore(target, bytes, PASSWORD);
    expect(right.status).toBe(200);
    expect(((await (await target.request("/api/me")).json()) as { profile: { fullName: string } }).profile.fullName).toBe("Avery Lee");
  });

  it("reads the password whatever case the request names its JSON in", async () => {
    const exported = await app().request("/api/portability/export", {
      method: "POST",
      headers: { "Content-Type": "Application/JSON; charset=utf-8" },
      body: JSON.stringify({ password: PASSWORD }),
    });
    expect(exported.status).toBe(200);
    expect(isLockedBackup(new Uint8Array(await exported.arrayBuffer()))).toBe(true);
  });

  it("turns away a password that is too short, and still exports plain backups", async () => {
    const source = app();
    const short = await source.request("/api/portability/export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "short" }),
    });
    expect(short.status).toBe(400);
    expect(await short.json()).toEqual({ error: "password-too-short" });

    const plain = await source.request("/api/portability/export", { method: "POST" });
    expect(plain.status).toBe(200);
    expect(plain.headers.get("content-disposition")).toContain('filename="docier-backup.zip"');
    const bytes = await plain.arrayBuffer();
    expect(isLockedBackup(new Uint8Array(bytes))).toBe(false);
    expect((await restore(app(), bytes)).status).toBe(200);
  });
});
