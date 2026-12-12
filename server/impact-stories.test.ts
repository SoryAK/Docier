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

type Check = { roleId: string; achievementId: string; title: string; statement: string; hash: string };
type Published = { projection: { roles: Array<{ stories: Array<{ achievementId: string }> }> } };

async function checkSetup(settings: Record<string, unknown> = {}) {
  const ctx = await setup();
  await ctx.app.request(
    "/api/work-map/settings",
    json("PUT", { slug: "check-page", visibility: "unlisted", sections: ["profile", "history", "stories"], ...settings }),
  );
  const achievementId = ctx.a.achievementIds[0]!;
  const base = `/api/work-map/roles/${ctx.a.id}/achievements/${achievementId}/story`;
  await ctx.app.request(base, json("PUT", story()));
  const toCheck = async () => ((await (await ctx.app.request("/api/work-map/stories/to-check")).json()) as { stories: Check[] }).stories;
  const publish = (body?: unknown) => ctx.app.request("/api/work-map/publish", json("POST", body ?? {}));
  const shown = async (response: Response) =>
    ((await response.json()) as Published).projection.roles.flatMap((role) => role.stories.map((item) => item.achievementId));
  return { ...ctx, achievementId, base, check: `${base}/check`, toCheck, publish, shown };
}

describe("the check before a story is published", () => {
  it("stops publishing once on a new or changed story", async () => {
    const { db, app, a, achievementId, base, check, toCheck, publish, shown } = await checkSetup();
    try {
      const stopped = await publish();
      expect(stopped.status).toBe(409);
      const body = (await stopped.json()) as { error: string; stories: Check[] };
      expect(body.error).toBe("stories-unchecked");
      expect(body.stories).toEqual([
        expect.objectContaining({ roleId: a.id, achievementId, statement: "Cut late orders.", hash: expect.any(String) }),
      ]);

      const [pending] = await toCheck();
      const confirm = await app.request(check, json("POST", { hash: pending!.hash, decision: "confirmed" }));
      expect(confirm.status).toBe(204);
      const ok = await publish();
      expect(ok.status).toBe(201);
      expect(await shown(ok)).toEqual([achievementId]);

      await app.request(base, json("PUT", story({ result: "Orders now ship a day early." })));
      expect((await publish()).status).toBe(409);

      const [again] = await toCheck();
      await app.request(check, json("POST", { hash: again!.hash, decision: "confirmed" }));
      await app.request(base, json("PUT", story({ result: "Orders now ship a day early.", featured: true })));
      expect((await publish()).status).toBe(201);
    } finally {
      db.close();
    }
  });

  it("leaves a story off until it changes or is turned back on", async () => {
    const { db, app, achievementId, base, check, toCheck, publish, shown } = await checkSetup();
    try {
      const [pending] = await toCheck();
      expect((await app.request(check, json("POST", { hash: pending!.hash, decision: "left-off" }))).status).toBe(204);
      const first = await publish();
      expect(first.status).toBe(201);
      expect(await shown(first)).toEqual([]);
      expect((await publish()).status).toBe(201);
      expect(await toCheck()).toEqual([]);

      await app.request(base, json("PUT", story({ result: "A different result." })));
      expect(await toCheck()).toHaveLength(1);

      const [fresh] = await toCheck();
      await app.request(check, json("POST", { hash: fresh!.hash, decision: "left-off" }));
      expect(await toCheck()).toEqual([]);
      expect((await app.request(check, json("DELETE"))).status).toBe(204);
      expect(await toCheck()).toHaveLength(1);
      expect((await publish()).status).toBe(409);
      expect(achievementId).toBeTruthy();
    } finally {
      db.close();
    }
  });

  it("refuses a decision made on an older version of the story", async () => {
    const { db, app, base, check, toCheck, read, a } = await checkSetup();
    try {
      const [pending] = await toCheck();
      await app.request(base, json("PUT", story({ result: "Changed after it was shown." })));
      const stale = await app.request(check, json("POST", { hash: pending!.hash, decision: "confirmed" }));
      expect(stale.status).toBe(409);
      expect(await stale.json()).toEqual({ error: "hash-stale" });
      expect((await read()).find((role) => role.id === a.id)!.achievementStories[0]!.check).toBeNull();
      const bad = await app.request(check, json("POST", { hash: (await toCheck())[0]!.hash, decision: "maybe" }));
      expect(bad.status).toBe(400);
    } finally {
      db.close();
    }
  });

  it("publishes without the unchecked story when asked to skip, and records nothing", async () => {
    const { db, app, a, toCheck, publish, shown, read } = await checkSetup();
    try {
      const response = await publish({ skipUnchecked: true });
      expect(response.status).toBe(201);
      expect(await shown(response)).toEqual([]);
      expect(await toCheck()).toHaveLength(1);
      expect((await read()).find((role) => role.id === a.id)!.achievementStories[0]!.check).toBeNull();
    } finally {
      db.close();
    }
  });

  it("asks nothing when the stories section is off or the page is anonymous", async () => {
    for (const settings of [{ sections: ["profile", "history"] }, { visibility: "anonymous" }]) {
      const { db, toCheck, publish } = await checkSetup(settings);
      try {
        expect(await toCheck()).toEqual([]);
        expect((await publish()).status).toBe(201);
      } finally {
        db.close();
      }
    }
  });

  it("doesn't call the Relay up to date while a ready story waits for its check", async () => {
    const { db, app, publish } = await checkSetup();
    try {
      expect((await publish({ skipUnchecked: true })).status).toBe(201);
      const relay = async () => ((await (await app.request("/api/work-map/relay")).json()) as { relay: Record<string, unknown> }).relay;
      expect(await relay()).toMatchObject({ state: "changed", changes: ["1 story waiting for its check"], storiesWaiting: 1 });
    } finally {
      db.close();
    }
  });

  it("refuses a private page for being private, without asking about its stories first", async () => {
    const { db, toCheck, publish } = await checkSetup({ visibility: "private" });
    try {
      expect(await toCheck()).toEqual([]);
      const refused = await publish();
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({ error: "private-not-publishable" });
    } finally {
      db.close();
    }
  });

  it("keeps a decision out of the job's undo list and records it as an audit event", async () => {
    const { db, app, a, achievementId, check, toCheck } = await checkSetup();
    try {
      const before = (db.prepare("SELECT COUNT(*) AS n FROM role_edits WHERE role_id = ?").get(a.id) as { n: number }).n;
      const [pending] = await toCheck();
      await app.request(check, json("POST", { hash: pending!.hash, decision: "confirmed" }));
      expect((db.prepare("SELECT COUNT(*) AS n FROM role_edits WHERE role_id = ?").get(a.id) as { n: number }).n).toBe(before);
      const event = db.prepare("SELECT detail_json FROM audit_events WHERE event_type = 'story-check-decided'").get() as { detail_json: string };
      expect(JSON.parse(event.detail_json)).toMatchObject({ hash: pending!.hash, roleId: a.id, achievementId, decision: "confirmed" });
      // Writing the answer must not change what it answers.
      expect(await toCheck()).toEqual([]);
    } finally {
      db.close();
    }
  });
});

describe("the owner rewording or deleting an achievement with a story", () => {
  it("keeps the id, story, title and month when the line is reworded, and asks for the check again", async () => {
    const { db, app, read, a } = await checkSetup();
    try {
      const achievementId = a.achievementIds[0]!;
      await app.request(`/api/work-map/roles/${a.id}/achievements/${achievementId}`, json("PUT", { title: "Late orders", date: "2024-03" }));
      const [pending] = await (await app.request("/api/work-map/stories/to-check")).json().then((body) => (body as { stories: Check[] }).stories);
      await app.request(`/api/work-map/roles/${a.id}/achievements/${achievementId}/story/check`, json("POST", { hash: pending!.hash, decision: "confirmed" }));
      expect((await app.request("/api/work-map/publish", json("POST", {}))).status).toBe(201);

      const put = await app.request(`/api/work-map/roles/${a.id}`, json("PUT", { achievements: ["Cut late orders by half."], achievementIds: [achievementId] }));
      expect(put.status).toBe(200);
      const role = (await read()).find((item) => item.id === a.id)! as Role & { achievementTitles: string[]; achievementDates: string[] };
      expect(role.achievements).toEqual(["Cut late orders by half."]);
      expect(role.achievementIds).toEqual([achievementId]);
      expect(role.achievementTitles).toEqual(["Late orders"]);
      expect(role.achievementDates).toEqual(["2024-03"]);
      expect(role.achievementStories[0]).toMatchObject({ problem: "Orders were late.", check: { decision: "confirmed" } });
      expect((role.achievementStories[0] as Story & { unmatched?: boolean }).unmatched).toBeUndefined();

      // The wording is part of what was checked, so the next publish asks again.
      const stopped = await app.request("/api/work-map/publish", json("POST", {}));
      expect(stopped.status).toBe(409);
      expect(((await stopped.json()) as { stories: Check[] }).stories).toEqual([
        expect.objectContaining({ achievementId, statement: "Cut late orders by half." }),
      ]);
    } finally {
      db.close();
    }
  });

  it("deletes the line and its story when the owner leaves it out, and it stays gone", async () => {
    const { db, app, read, a } = await setup();
    try {
      const first = a.achievementIds[0]!;
      await app.request(`/api/work-map/roles/${a.id}`, json("PUT", { achievements: ["Cut late orders.", "Trained the pickers."], achievementIds: [first, ""] }));
      const [kept, second] = (await read()).find((item) => item.id === a.id)!.achievementIds;
      expect(kept).toBe(first);
      await app.request(`/api/work-map/roles/${a.id}/achievements/${first}/story`, json("PUT", story()));

      const put = await app.request(`/api/work-map/roles/${a.id}`, json("PUT", { achievements: ["Trained the pickers."], achievementIds: [second] }));
      expect(put.status).toBe(200);
      let role = (await read()).find((item) => item.id === a.id)!;
      expect(role.achievements).toEqual(["Trained the pickers."]);
      expect(role.achievementStories).toEqual([null]);

      // A later edit of another field, or of the lines, doesn't bring it back.
      await app.request(`/api/work-map/roles/${a.id}`, json("PUT", { description: "Ran the floor." }));
      await app.request(`/api/work-map/roles/${a.id}`, json("PUT", { achievements: ["Trained all the pickers."], achievementIds: [second] }));
      role = (await read()).find((item) => item.id === a.id)!;
      expect(role.achievements).toEqual(["Trained all the pickers."]);
      expect(role.achievementIds).toEqual([second]);
      expect(JSON.stringify(role)).not.toContain("Orders were late.");

      // The last line can go too, when its id list says so.
      await app.request(`/api/work-map/roles/${a.id}`, json("PUT", { achievements: [], achievementIds: [] }));
      expect((await read()).find((item) => item.id === a.id)!.achievements).toEqual([]);
    } finally {
      db.close();
    }
  });
});
