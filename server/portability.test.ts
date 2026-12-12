import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";

describe("document portability", () => {
  it("exports and restores vault rows and files with checksums", async () => {
    const sourceDir = mkdtempSync(join(tmpdir(), "proforna-source-"));
    const targetDir = mkdtempSync(join(tmpdir(), "proforna-target-"));
    const sourceDb = openDatabase(":memory:");
    const targetDb = openDatabase(":memory:");
    const source = createApp(sourceDb, { uploadsDir: sourceDir });
    const target = createApp(targetDb, { uploadsDir: targetDir });
    try {
      const form = new FormData();
      form.set(
        "file",
        new File(["career evidence"], "retrospective.txt", {
          type: "text/plain",
        }),
      );
      form.set("category", "evidence");
      expect(
        (await source.request("/api/documents", { method: "POST", body: form }))
          .status,
      ).toBe(201);

      const archiveResponse = await source.request("/api/portability/export");
      expect(archiveResponse.status).toBe(200);
      const restoreForm = new FormData();
      restoreForm.set(
        "archive",
        new File(
          [await archiveResponse.arrayBuffer()],
          "proforna-export.zip",
          { type: "application/zip" },
        ),
      );
      const restored = await target.request("/api/portability/restore", {
        method: "POST",
        body: restoreForm,
      });
      expect(restored.status).toBe(200);

      const documents = (await (
        await target.request("/api/documents")
      ).json()) as { documents: Array<{ id: string; originalName: string }> };
      expect(documents.documents[0].originalName).toBe("retrospective.txt");
      const downloaded = await target.request(
        `/api/documents/${documents.documents[0].id}`,
      );
      expect(await downloaded.text()).toBe("career evidence");
    } finally {
      sourceDb.close();
      targetDb.close();
      rmSync(sourceDir, { recursive: true, force: true });
      rmSync(targetDir, { recursive: true, force: true });
    }
  });

  it("rejects a restored file name that leaves the upload folder", async () => {
    const sourceDir = mkdtempSync(join(tmpdir(), "proforna-source-"));
    const targetDir = mkdtempSync(join(tmpdir(), "proforna-target-"));
    const sourceDb = openDatabase(":memory:");
    const targetDb = openDatabase(":memory:");
    const source = createApp(sourceDb, { uploadsDir: sourceDir });
    const target = createApp(targetDb, { uploadsDir: targetDir });
    try {
      const form = new FormData();
      form.set("file", new File(["career evidence"], "retrospective.txt", { type: "text/plain" }));
      expect((await source.request("/api/documents", { method: "POST", body: form })).status).toBe(201);
      const archive = unzipSync(new Uint8Array(await (await source.request("/api/portability/export")).arrayBuffer()));
      const data = JSON.parse(strFromU8(archive["data.json"])) as {
        tables: { documents: Array<{ stored_name: string }> };
      };
      data.tables.documents[0].stored_name = "../outside.txt";
      archive["data.json"] = strToU8(JSON.stringify(data));
      const manifest = JSON.parse(strFromU8(archive["manifest.json"])) as { checksums: Record<string, string> };
      manifest.checksums["data.json"] = createHash("sha256").update(archive["data.json"]).digest("hex");
      archive["manifest.json"] = strToU8(JSON.stringify(manifest));
      const restoreForm = new FormData();
      restoreForm.set("archive", new File([zipSync(archive)], "proforna-export.zip", { type: "application/zip" }));
      const restored = await target.request("/api/portability/restore", { method: "POST", body: restoreForm });
      expect(restored.status).toBe(400);
      expect(((await restored.json()) as { error: string }).error).toBe("path-invalid");
      const documents = (await (await target.request("/api/documents")).json()) as { documents: unknown[] };
      expect(documents.documents).toEqual([]);
    } finally {
      sourceDb.close();
      targetDb.close();
      rmSync(sourceDir, { recursive: true, force: true });
      rmSync(targetDir, { recursive: true, force: true });
    }
  });

  it("brings a story, its photo, its other jobs and its sources' sides back from a backup", async () => {
    const sourceDir = mkdtempSync(join(tmpdir(), "proforna-source-"));
    const targetDir = mkdtempSync(join(tmpdir(), "proforna-target-"));
    const sourceDb = openDatabase(":memory:");
    const targetDb = openDatabase(":memory:");
    const source = createApp(sourceDb, {
      uploadsDir: sourceDir,
      pages: { fetch: async (url) => ({ url, contentType: "text/html", html: "<title>Piece</title>" }) },
    });
    const target = createApp(targetDb, { uploadsDir: targetDir });
    const json = (method: string, body: unknown) => ({
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    try {
      await source.request(
        "/api/history",
        json("POST", {
          experience: [
            { company: "Acme", title: "Lead", isCurrent: true, achievements: ["Cut late orders."] },
            { company: "Beta", title: "Planner", achievements: ["Ran the move."] },
          ],
        }),
      );
      type Role = {
        id: string;
        organization: string;
        achievementIds: string[];
        achievementStories: Array<{ problem: string; featured: boolean; alsoOn: string[]; photos: Array<{ mediaId: string; when: string; caption: string }> } | null>;
        linkedEvidence: Array<{ pin: { side?: string } | null }>;
        media: Array<{ id: string; url: string }>;
      };
      const roles = async (app: typeof source) => ((await (await app.request("/api/work-map")).json()) as { roles: Role[] }).roles;
      const read = async (app: typeof source) => (await roles(app)).find((item) => item.organization === "Acme")!;
      const role = await read(source);
      const other = (await roles(source)).find((item) => item.organization === "Beta")!;
      const photoBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
      const photoForm = new FormData();
      photoForm.set("photo", new File([photoBytes], "before.png", { type: "image/png" }));
      const uploaded = await source.request(`/api/work-map/roles/${role.id}/photos`, { method: "POST", body: photoForm });
      expect(uploaded.status).toBe(201);
      const photo = ((await uploaded.json()) as { media: { id: string } }).media;
      const achievementId = role.achievementIds[0]!;
      const created = await source.request(
        `/api/work-map/roles/${role.id}/linked-evidence`,
        json("POST", {
          url: "https://news.example/piece",
          title: "Piece",
          outlet: "News",
          kind: "article",
          credit: "about-my-work",
          pin: { kind: "achievement", id: achievementId },
          isPublic: true,
        }),
      );
      const { linkedEvidence } = (await created.json()) as { linkedEvidence: { id: string } };
      await source.request(
        `/api/work-map/roles/${role.id}/achievements/${achievementId}/story`,
        json("PUT", {
          problem: "Orders were late.",
          action: "I rebuilt the route.",
          result: "On time.",
          featured: true,
          alsoOn: [other.id],
          photos: [{ mediaId: photo.id, when: "before", caption: "The jammed line" }],
        }),
      );
      await source.request(`/api/work-map/roles/${role.id}/linked-evidence/${linkedEvidence.id}/side`, json("PUT", { side: "problem" }));

      const archive = await source.request("/api/portability/export");
      const form = new FormData();
      form.set("archive", new File([await archive.arrayBuffer()], "proforna-export.zip", { type: "application/zip" }));
      expect((await target.request("/api/portability/restore", { method: "POST", body: form })).status).toBe(200);

      const restored = await read(target);
      expect(restored.achievementStories[0]).toMatchObject({ problem: "Orders were late.", featured: true, check: null });
      expect(restored.linkedEvidence[0]!.pin).toMatchObject({ side: "problem" });
      // The other job and the photo come back, and the story still points at both.
      const restoredOther = (await roles(target)).find((item) => item.organization === "Beta")!;
      expect(restored.achievementStories[0]!.alsoOn).toEqual([restoredOther.id]);
      const [storyPhoto] = restored.achievementStories[0]!.photos;
      expect(storyPhoto).toMatchObject({ when: "before", caption: "The jammed line" });
      const media = restored.media.find((item) => item.id === storyPhoto!.mediaId);
      expect(media).toBeTruthy();
      const file = await target.request(media!.url);
      expect(file.status).toBe(200);
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(photoBytes);
    } finally {
      sourceDb.close();
      targetDb.close();
      rmSync(sourceDir, { recursive: true, force: true });
      rmSync(targetDir, { recursive: true, force: true });
    }
  });

  it("configures adapter metadata without accepting embedded secrets", async () => {
    const db = openDatabase(":memory:");
    const app = createApp(db);
    try {
      expect(
        (
          await app.request("/api/integrations", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              kind: "calendar",
              label: "Work calendar",
              config: { calendarId: "primary" },
            }),
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await app.request("/api/integrations", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              kind: "email",
              label: "Inbox",
              config: { accessToken: "do-not-store" },
            }),
          })
        ).status,
      ).toBe(400);
    } finally {
      db.close();
    }
  });
});
