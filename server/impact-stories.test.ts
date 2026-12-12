import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db";

type Story = {
  problem: string;
  action: string;
  result: string;
  numbers: Array<{ value: string; label: string }>;
  photos: Array<{ mediaId: string; when: string; caption: string }>;
  alsoOn: string[];
  featured: boolean;
  check: unknown;
};
type Role = {
  id: string;
  achievements: string[];
  achievementIds: string[];
  achievementStories: Array<Story | null>;
  media: Array<{ id: string }>;
  linkedEvidence: Array<{ id: string; pin: { kind: string; side?: string } | null }>;
};

const json = (method: string, body?: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

const story = (extra: Record<string, unknown> = {}) => ({
  problem: "Orders were late.",
  action: "I rebuilt the picking route.",
  result: "Orders went out on time.",
  numbers: [{ value: "40%", label: "faster" }],
  photos: [],
  alsoOn: [],
  featured: false,
  ...extra,
});

async function setup() {
  const db = openDatabase(":memory:");
  const app = createApp(db, {
    pages: { fetch: async (url) => ({ url, contentType: "text/html", html: "<title>Piece</title>" }) },
  });
  await app.request(
    "/api/history",
    json("POST", {
      experience: [
        { company: "Acme", title: "Lead", isCurrent: true, achievements: ["Cut late orders."] },
        { company: "Beta", title: "Planner", achievements: ["Ran the move."] },
        { company: "Gamma", title: "Intern", achievements: ["Filed the records."] },
      ],
    }),
  );
  const read = async () => ((await (await app.request("/api/work-map")).json()) as { roles: Role[] }).roles;
  const roles = await read();
  const byName = (statement: string) => roles.find((role) => role.achievements[0] === statement)!;
  return { db, app, read, a: byName("Cut late orders."), b: byName("Ran the move."), c: byName("Filed the records.") };
}

describe("impact stories on achievements", () => {
  it("adds, reads, changes and removes a story with the same fields", async () => {
    const { db, app, read, a } = await setup();
    try {
      const achievementId = a.achievementIds[0]!;
      const path = `/api/work-map/roles/${a.id}/achievements/${achievementId}/story`;
      const pinned = await app.request(
        `/api/work-map/roles/${a.id}/linked-evidence`,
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
      expect(pinned.status).toBe(201);

      const put = await app.request(path, json("PUT", story()));
      expect(put.status).toBe(200);
      const first = (await read()).find((role) => role.id === a.id)!;
      expect(first.achievementStories[0]).toMatchObject({ problem: "Orders were late.", numbers: [{ value: "40%", label: "faster" }], check: null });

      await app.request(path, json("PUT", story({ result: "Orders now ship a day early." })));
      expect((await read()).find((role) => role.id === a.id)!.achievementStories[0]!.result).toBe("Orders now ship a day early.");

      expect((await app.request(path, json("DELETE"))).status).toBe(204);
      const after = (await read()).find((role) => role.id === a.id)!;
      expect(after.achievementStories[0]).toBeNull();
      expect(after.achievements[0]).toBe("Cut late orders.");
      expect(after.linkedEvidence).toHaveLength(1);
      expect(after.linkedEvidence[0]!.pin).toMatchObject({ kind: "achievement", id: achievementId });

      expect((await app.request(path, json("PUT", { problem: 4 }))).status).toBe(400);
      expect((await app.request(path, json("PUT", story({ problem: "x".repeat(5000) })))).status).toBe(400);
      expect((await app.request(`/api/work-map/roles/${a.id}/achievements/nope/story`, json("PUT", story()))).status).toBe(404);
      expect((await app.request(`/api/work-map/roles/nope/achievements/${achievementId}/story`, json("PUT", story()))).status).toBe(404);
    } finally {
      db.close();
    }
  });

  it("keeps the stored check but clears a flag when the owner saves", async () => {
    const { db, app, read, a } = await setup();
    try {
      const achievementId = a.achievementIds[0]!;
      const path = `/api/work-map/roles/${a.id}/achievements/${achievementId}/story`;
      await app.request(path, json("PUT", story()));
      const stored = db.prepare("SELECT achievements_json FROM work_history WHERE id = ?").get(a.id) as { achievements_json: string };
      const items = JSON.parse(stored.achievements_json) as Array<{ story: Record<string, unknown> }>;
      items[0]!.story.check = { hash: "abc", decision: "confirmed", at: "2026-12-01T00:00:00.000Z" };
      items[0]!.story.unmatched = true;
      db.prepare("UPDATE work_history SET achievements_json = ? WHERE id = ?").run(JSON.stringify(items), a.id);

      await app.request(path, json("PUT", story({ check: null, unmatched: true })));
      const saved = (await read()).find((role) => role.id === a.id)!.achievementStories[0] as Story & { unmatched?: boolean };
      expect(saved.check).toEqual({ hash: "abc", decision: "confirmed", at: "2026-12-01T00:00:00.000Z" });
      expect(saved.unmatched).toBeUndefined();
    } finally {
      db.close();
    }
  });

  it("records the story as a change to the job that can be undone", async () => {
    const { db, app, a } = await setup();
    try {
      const achievementId = a.achievementIds[0]!;
      await app.request(`/api/work-map/roles/${a.id}/achievements/${achievementId}/story`, json("PUT", story()));
      await app.request(`/api/work-map/roles/${a.id}/achievements/${achievementId}/story`, json("PUT", story({ result: "Better." })));
      const summaries = (db.prepare("SELECT summary FROM role_edits WHERE role_id = ? ORDER BY at, rowid").all(a.id) as Array<{ summary: string }>).map((row) => row.summary);
      expect(summaries).toContain("Wrote the story for Cut late orders.");
      expect(summaries).toContain("Changed the story for Cut late orders.");
    } finally {
      db.close();
    }
  });

  it("features one story at a time", async () => {
    const { db, app, read, a, b } = await setup();
    try {
      await app.request(`/api/work-map/roles/${a.id}/achievements/${a.achievementIds[0]}/story`, json("PUT", story({ featured: true })));
      await app.request(`/api/work-map/roles/${b.id}/achievements/${b.achievementIds[0]}/story`, json("PUT", story({ featured: true })));
      const roles = await read();
      expect(roles.find((role) => role.id === a.id)!.achievementStories[0]!.featured).toBe(false);
      expect(roles.find((role) => role.id === b.id)!.achievementStories[0]!.featured).toBe(true);
    } finally {
      db.close();
    }
  });

  it("drops jobs and photos that are gone", async () => {
    const { db, app, read, a, c } = await setup();
    try {
      const media = (await (await app.request(`/api/work-map/roles/${a.id}/media`, json("POST", { url: "https://img.example/a.jpg", kind: "photo", title: "Floor" }))).json()) as {
        media: { id: string };
      };
      const path = `/api/work-map/roles/${a.id}/achievements/${a.achievementIds[0]}/story`;
      await app.request(path, json("PUT", story({ alsoOn: [c.id, a.id], photos: [{ mediaId: media.media.id, when: "before", caption: "Before" }] })));
      const saved = (await read()).find((role) => role.id === a.id)!.achievementStories[0]!;
      expect(saved.alsoOn).toEqual([c.id]);
      expect(saved.photos).toHaveLength(1);

      expect((await app.request(`/api/work-map/roles/${c.id}`, json("DELETE"))).status).toBeLessThan(300);
      expect((await app.request(`/api/work-map/roles/${a.id}/media/${media.media.id}`, json("DELETE"))).status).toBeLessThan(300);
      const after = (await read()).find((role) => role.id === a.id)!.achievementStories[0]!;
      expect(after.alsoOn).toEqual([]);
      expect(after.photos).toEqual([]);
      expect(after.problem).toBe("Orders were late.");
    } finally {
      db.close();
    }
  });

  it("marks which side a source backs, and forgets it when the story goes", async () => {
    const { db, app, read, a } = await setup();
    try {
      const achievementId = a.achievementIds[0]!;
      const created = await app.request(
        `/api/work-map/roles/${a.id}/linked-evidence`,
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
      await app.request(`/api/work-map/roles/${a.id}/achievements/${achievementId}/story`, json("PUT", story()));

      const side = await app.request(`/api/work-map/roles/${a.id}/linked-evidence/${linkedEvidence.id}/side`, json("PUT", { side: "problem" }));
      expect(side.status).toBe(204);
      expect((await read()).find((role) => role.id === a.id)!.linkedEvidence[0]!.pin).toMatchObject({ side: "problem" });
      expect((await app.request(`/api/work-map/roles/${a.id}/linked-evidence/${linkedEvidence.id}/side`, json("PUT", { side: "sideways" }))).status).toBe(400);
      expect((await app.request(`/api/work-map/roles/${a.id}/linked-evidence/nope/side`, json("PUT", { side: "problem" }))).status).toBe(404);

      await app.request(`/api/work-map/roles/${a.id}/achievements/${achievementId}/story`, json("DELETE"));
      const pin = (await read()).find((role) => role.id === a.id)!.linkedEvidence[0]!.pin!;
      expect(pin).toMatchObject({ kind: "achievement" });
      expect(pin.side).toBeUndefined();
    } finally {
      db.close();
    }
  });
});
