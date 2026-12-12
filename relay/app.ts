import { SCHEDULE_TYPE_LABEL, WORK_MODE_LABEL } from "../core/role-work-setup";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import { checkRequestBody, isMissingJsonBody } from "../server/request-body";
import { groupLinkedEvidence, groupStories, limitProjection, type PublishedLinkedEvidence, type WorkMapPublishSection } from "../core/index";
import { registerAsks } from "./asks";
import { handleMcp, type PublicationRead, type PublicationSnapshot } from "./mcp";

type RelayProjection = PublicationSnapshot;
type RelayRole = RelayProjection["roles"][number];
type RelayStory = NonNullable<RelayRole["stories"]>[number];

type JsonObject = Record<string, unknown>;

export type RelayOptions = {
  /**
   * Issue the access cookie without `Secure`, for trying the Relay over plain
   * HTTP from another device on a local network. Never set it on a hosted Relay.
   */
  insecureCookies?: boolean;
};

export function createRelayApp(db: DatabaseSync, ownerToken: string, options: RelayOptions = {}): Hono {
  const app = new Hono();

  // Visitors only send small forms and events; the owner sends whole publications.
  const tooLarge = (c: Context) => c.json({ error: "too-large" }, 413);
  app.use("/r/*", bodyLimit({ maxSize: 64 * 1024, onError: tooLarge }));
  app.use("/mcp", bodyLimit({ maxSize: 64 * 1024, onError: tooLarge }));
  app.use("/relay/*", bodyLimit({ maxSize: 10 * 1024 * 1024, onError: tooLarge }));
  // /mcp answers bad JSON in its own JSON-RPC shape, so it is not checked here.
  app.use("/r/*", checkRequestBody());
  app.use("/relay/*", checkRequestBody());
  app.onError((err, c) => {
    if (isMissingJsonBody(err, c)) {
      return c.json({ error: "invalid-body" }, 400);
    }
    return c.text("Internal Server Error", 500);
  });

  registerAsks(app, db, (c) => isOwner(c.req.header("authorization"), ownerToken));

  app.get("/health", (c) => c.json({ ok: true, service: "proforna-relay" }));

  app.on(["GET", "DELETE"], "/mcp", (c) => c.body(null, 405));

  app.post("/mcp", async (c) => {
    if (!originAllowed(c.req.header("origin"), c.req.header("host"))) {
      return c.json(
        {
          jsonrpc: "2.0",
          error: { code: -32600, message: "Origin is not allowed." },
        },
        403,
      );
    }
    let payload: unknown;
    try {
      payload = await c.req.json();
    } catch {
      return c.json(
        { jsonrpc: "2.0", error: { code: -32700, message: "Parse error." } },
        400,
      );
    }
    const outcome = handleMcp(
      payload,
      {
        protocolVersion: c.req.header("mcp-protocol-version"),
        method: c.req.header("mcp-method"),
        toolName: c.req.header("mcp-name"),
      },
      (slug, token) => readPublication(db, slug, token),
    );
    if (outcome.servedPublicationSlug) {
      db.prepare(
        `INSERT INTO relay_events
          (id, slug, event_type, section, occurred_at)
         VALUES (?, ?, 'read', NULL, ?)`,
      ).run(randomUUID(), outcome.servedPublicationSlug, new Date().toISOString());
    }
    if (!outcome.body) return c.body(null, outcome.status);
    return c.json(outcome.body, outcome.status);
  });

  app.put("/relay/publications/:slug", async (c) => {
    if (!isOwner(c.req.header("authorization"), ownerToken)) {
      return c.json({ error: "Unauthorized." }, 401);
    }
    const body = (await c.req.json()) as { projection?: unknown };
    const projection = parseProjection(body.projection);
    if (!projection || projection.slug !== c.req.param("slug")) {
      return c.json({ error: "Invalid projection bundle." }, 400);
    }
    if (projection.visibility === "private") {
      return c.json({ error: "Private projections cannot be relayed." }, 400);
    }
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO relay_publications
        (slug, projection_json, visibility, expires_at, published_at,
         revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)
       ON CONFLICT(slug) DO UPDATE SET
         projection_json = excluded.projection_json,
         visibility = excluded.visibility,
         expires_at = excluded.expires_at,
         published_at = excluded.published_at,
         revoked_at = NULL`,
    ).run(
      projection.slug,
      JSON.stringify(projection),
      projection.visibility,
      // A page sent without an expiry never expires.
      projection.expiresAt ?? null,
      now,
    );
    return c.json({ slug: projection.slug, publishedAt: now }, 201);
  });

  app.delete("/relay/publications/:slug", (c) => {
    if (!isOwner(c.req.header("authorization"), ownerToken)) {
      return c.json({ error: "Unauthorized." }, 401);
    }
    const result = db
      .prepare(
        "UPDATE relay_publications SET revoked_at = ? WHERE slug = ? AND revoked_at IS NULL",
      )
      .run(new Date().toISOString(), c.req.param("slug"));
    return result.changes
      ? c.json({ ok: true })
      : c.json({ error: "Publication not found." }, 404);
  });

  app.post("/relay/publications/:slug/grants", async (c) => {
    if (!isOwner(c.req.header("authorization"), ownerToken)) {
      return c.json({ error: "Unauthorized." }, 401);
    }
    const body = (await c.req.json()) as {
      token?: unknown;
      expiresAt?: unknown;
      sections?: unknown;
    };
    if (typeof body.token !== "string" || typeof body.expiresAt !== "string") {
      return c.json({ error: "Token and expiry are required." }, 400);
    }
    const sections = grantSections(body.sections);
    if (sections === false) return c.json({ error: "Sections must be a list." }, 400);
    db.prepare(
      `INSERT INTO relay_grants
        (id, slug, token_hash, expires_at, revoked_at, sections_json)
       VALUES (?, ?, ?, ?, NULL, ?)`,
    ).run(
      randomUUID(),
      c.req.param("slug"),
      hashToken(body.token),
      body.expiresAt,
      sections ? JSON.stringify(sections) : null,
    );
    return c.json({ ok: true }, 201);
  });

  // Changes what one link opens and until when; the link itself stays the same.
  app.patch("/relay/publications/:slug/grants/:tokenHash", async (c) => {
    if (!isOwner(c.req.header("authorization"), ownerToken)) {
      return c.json({ error: "Unauthorized." }, 401);
    }
    const body = (await c.req.json().catch(() => ({}))) as { expiresAt?: unknown; sections?: unknown };
    const sections = grantSections(body.sections);
    if (typeof body.expiresAt !== "string" || sections === false) {
      return c.json({ error: "Expiry and sections are required." }, 400);
    }
    const result = db
      .prepare(
        `UPDATE relay_grants SET expires_at = ?, sections_json = ?
          WHERE slug = ? AND token_hash = ? AND revoked_at IS NULL`,
      )
      .run(
        body.expiresAt,
        sections ? JSON.stringify(sections) : null,
        c.req.param("slug"),
        c.req.param("tokenHash"),
      );
    return result.changes ? c.json({ ok: true }) : c.json({ error: "Link not found." }, 404);
  });

  // When links were opened, after a point, so the owner can add them to Activity.
  app.get("/relay/grants/opens", (c) => {
    if (!isOwner(c.req.header("authorization"), ownerToken)) {
      return c.json({ error: "Unauthorized." }, 401);
    }
    const opens = db
      .prepare(
        `SELECT id, slug, token_hash AS tokenHash, opened_at AS openedAt
           FROM relay_grant_opens WHERE opened_at > ? ORDER BY opened_at LIMIT 500`,
      )
      .all(c.req.query("after") ?? "");
    return c.json({ opens });
  });

  app.delete("/relay/publications/:slug/grants/:tokenHash", (c) => {
    if (!isOwner(c.req.header("authorization"), ownerToken)) {
      return c.json({ error: "Unauthorized." }, 401);
    }
    // The owner names the link by the hash of its token; the token itself is
    // never sent back once it has been handed out.
    db.prepare(
      `UPDATE relay_grants SET revoked_at = ?
        WHERE slug = ? AND token_hash = ? AND revoked_at IS NULL`,
    ).run(new Date().toISOString(), c.req.param("slug"), c.req.param("tokenHash"));
    return c.json({ ok: true });
  });

  app.post("/relay/publications/:slug/erase", (c) => {
    if (!isOwner(c.req.header("authorization"), ownerToken)) {
      return c.json({ error: "Unauthorized." }, 401);
    }
    const slug = c.req.param("slug");
    db.exec("BEGIN");
    try {
      for (const table of ["relay_events", "relay_requests", "relay_grant_opens", "relay_grants", "relay_publications"]) {
        db.prepare(`DELETE FROM ${table} WHERE slug = ?`).run(slug);
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    // Erasing a page that is already gone is not an error.
    return c.json({ ok: true });
  });

  app.get("/r/:slug", (c) => {
    const slug = c.req.param("slug");
    // Never pass this page's address on to the map tiles, scripts or links it loads.
    c.header("Referrer-Policy", "no-referrer");
    const linkToken = c.req.query("token");
    if (linkToken !== undefined) {
      // A share link carries its token once. Trade it for a cookie scoped to
      // this page, then send the viewer to the same address without it, so the
      // token leaves the address bar, history and any later request lines.
      const expiresAt = grantExpiry(db, slug, linkToken);
      const clean = new URL(c.req.url);
      clean.searchParams.delete("token");
      if (expiresAt) {
        setCookie(c, ACCESS_COOKIE, linkToken, {
          path: `/r/${encodeURIComponent(slug)}`,
          httpOnly: true,
          // Always Secure: a hosted Relay is reached over HTTPS, and browsers
          // accept Secure cookies on http://localhost. No request header decides it.
          secure: !options.insecureCookies,
          sameSite: "Lax",
          // The grant is checked on every visit; the cookie only decides when
          // the viewer has to open the link again.
          expires: new Date(
            Math.min(Date.parse(expiresAt), Date.now() + 30 * 86_400_000),
          ),
        });
      }
      c.header("Cache-Control", "no-store");
      return c.redirect(`${clean.pathname}${clean.search}`, 303);
    }
    const accessToken = getCookie(c, ACCESS_COOKIE) ?? null;
    if (accessToken) c.header("Cache-Control", "private, no-store");
    const projection = resolveProjection(db, slug, accessToken);
    if (!projection) {
      if (requiresAccess(db, c.req.param("slug"))) {
        return framedHtml(
          c,
          renderAccessRequestHtml(c.req.param("slug")),
          403,
        );
      }
      return framedHtml(
        c,
        "<!doctype html><title>Not available</title><h1>This publication is not available.</h1>",
        404,
      );
    }
    db.prepare(
      `INSERT INTO relay_events
        (id, slug, event_type, section, occurred_at)
       VALUES (?, ?, 'view', NULL, ?)`,
    ).run(randomUUID(), projection.slug, new Date().toISOString());
    recordGrantOpen(db, projection.slug, accessToken);
    return framedHtml(
      c,
      renderProjectionHtml(
        projection,
        c.req.query("view") === "journey" ? "journey" : "list",
        c.req.query("embed") === "1",
      ),
    );
  });

  app.post("/r/:slug/requests", async (c) => {
    if (!requiresAccess(db, c.req.param("slug"))) {
      return c.json({ error: "Publication not found." }, 404);
    }
    const body = (await c.req.json()) as JsonObject;
    const name = text(body.name);
    const email = text(body.email);
    if (!name || !email.includes("@")) {
      return c.json({ error: "A name and valid email are required." }, 400);
    }
    db.prepare(
      `INSERT INTO relay_requests
        (id, slug, requester_name, requester_email, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      randomUUID(),
      c.req.param("slug"),
      name,
      email,
      text(body.message),
      new Date().toISOString(),
    );
    return c.json({ ok: true }, 201);
  });

  app.post("/r/:slug/events", async (c) => {
    const body = (await c.req.json()) as JsonObject;
    const eventType = text(body.eventType);
    if (!["section", "contact"].includes(eventType)) {
      return c.json({ error: "Unsupported event." }, 400);
    }
    // A page left open after its page was erased must not bring its events back.
    const live = db
      .prepare("SELECT 1 FROM relay_publications WHERE slug = ? AND revoked_at IS NULL")
      .get(c.req.param("slug"));
    if (!live) return c.json({ error: "Publication not found." }, 404);
    db.prepare(
      `INSERT INTO relay_events
        (id, slug, event_type, section, occurred_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(
      randomUUID(),
      c.req.param("slug"),
      eventType,
      text(body.section) || null,
      new Date().toISOString(),
    );
    return c.json({ ok: true }, 201);
  });

  app.get("/relay/publications/:slug/analytics", (c) => {
    if (!isOwner(c.req.header("authorization"), ownerToken)) {
      return c.json({ error: "Unauthorized." }, 401);
    }
    const events = db
      .prepare(
        `SELECT event_type, section, COUNT(*) AS total
         FROM relay_events WHERE slug = ?
         GROUP BY event_type, section ORDER BY total DESC`,
      )
      .all(c.req.param("slug"));
    const requests = db
      .prepare("SELECT COUNT(*) AS total FROM relay_requests WHERE slug = ?")
      .get(c.req.param("slug")) as { total: number };
    return c.json({ events, inboundRequests: Number(requests.total) });
  });

  return app;
}

function readPublication(
  db: DatabaseSync,
  slug: string,
  token: string | null,
): PublicationRead {
  const projection = resolveProjection(db, slug, token);
  if (projection) return { ok: true, snapshot: projection };
  if (requiresAccess(db, slug)) return { ok: false, reason: "token-required" };
  return { ok: false, reason: "unavailable" };
}

function originAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true;
  try {
    return new URL(origin).host === (host ?? "");
  } catch {
    return false;
  }
}

function resolveProjection(
  db: DatabaseSync,
  slug: string,
  token: string | null,
): RelayProjection | null {
  const row = db
    .prepare(
      `SELECT projection_json, visibility, expires_at
       FROM relay_publications
       WHERE slug = ? AND revoked_at IS NULL`,
    )
    .get(slug) as JsonObject | undefined;
  if (!row) return null;
  if (row.expires_at && String(row.expires_at) <= new Date().toISOString()) {
    return null;
  }
  if (row.visibility === "access-controlled") {
    if (!token) return null;
    const grant = db
      .prepare(
        `SELECT id, sections_json FROM relay_grants
         WHERE slug = ? AND token_hash = ? AND revoked_at IS NULL
           AND expires_at > ?`,
      )
      .get(slug, hashToken(token), new Date().toISOString()) as
      | { id: string; sections_json: string | null }
      | undefined;
    if (!grant) return null;
    // A link may open only some of the page.
    const sections = grant.sections_json ? (JSON.parse(grant.sections_json) as WorkMapPublishSection[]) : null;
    return limitProjection(JSON.parse(String(row.projection_json)) as RelayProjection, sections);
  }
  return JSON.parse(String(row.projection_json)) as RelayProjection;
}

/** A list of section names, `null` for the whole page, or `false` when malformed. */
function grantSections(value: unknown): string[] | null | false {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) return false;
  return value as string[];
}

/**
 * Notes that a link opened its page. Reloads within half an hour count once,
 * so Activity shows visits rather than refreshes.
 */
function recordGrantOpen(db: DatabaseSync, slug: string, token: string | null) {
  if (!token) return;
  const hash = hashToken(token);
  const known = db
    .prepare("SELECT 1 FROM relay_grants WHERE slug = ? AND token_hash = ?")
    .get(slug, hash);
  if (!known) return;
  const now = new Date();
  const recent = db
    .prepare("SELECT 1 FROM relay_grant_opens WHERE token_hash = ? AND opened_at > ?")
    .get(hash, new Date(now.getTime() - 30 * 60_000).toISOString());
  if (recent) return;
  db.prepare(
    "INSERT INTO relay_grant_opens (id, slug, token_hash, opened_at) VALUES (?, ?, ?, ?)",
  ).run(randomUUID(), slug, hash, now.toISOString());
}

const ACCESS_COOKIE = "proforna_access";

/** When a token opens an access-controlled page, the time its grant runs out. */
function grantExpiry(db: DatabaseSync, slug: string, token: string): string | null {
  if (!token) return null;
  const grant = db
    .prepare(
      `SELECT expires_at FROM relay_grants
       WHERE slug = ? AND token_hash = ? AND revoked_at IS NULL
         AND expires_at > ?`,
    )
    .get(slug, hashToken(token), new Date().toISOString()) as
    | { expires_at: string }
    | undefined;
  return grant?.expires_at ?? null;
}

function requiresAccess(db: DatabaseSync, slug: string): boolean {
  const row = db
    .prepare(
      `SELECT visibility, expires_at FROM relay_publications
       WHERE slug = ? AND revoked_at IS NULL`,
    )
    .get(slug) as
    | { visibility: string; expires_at: string | null }
    | undefined;
  return Boolean(
    row &&
      row.visibility === "access-controlled" &&
      (!row.expires_at || row.expires_at > new Date().toISOString()),
  );
}

function parseProjection(value: unknown): RelayProjection | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const projection = value as JsonObject;
  if (
    typeof projection.id !== "string" ||
    typeof projection.slug !== "string" ||
    typeof projection.visibility !== "string" ||
    !projection.profile ||
    !Array.isArray(projection.roles) ||
    "occupantId" in projection
  ) {
    return null;
  }
  return projection as RelayProjection;
}

function framedHtml(c: Context, body: string, status: ContentfulStatusCode = 200) {
  c.header("Content-Security-Policy", "frame-ancestors *");
  return c.html(body, status);
}

function renderLinkedEvidence(item: PublishedLinkedEvidence): string {
  const title = escapeHtml(item.title);
  const link = /^https?:\/\//i.test(item.url)
    ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer nofollow">${title}</a>`
    : title;
  const meta = [
    item.outlet,
    item.publishedOn,
    item.credit === "names-me" ? "Credited by name" : "Covers work they contributed to",
  ]
    .filter(Boolean)
    .map(escapeHtml)
    .join(" · ");
  return `<li>${link}<span>${meta}</span>${item.quote ? `<q>${escapeHtml(item.quote)}</q>${item.timestamp ? ` <span>at ${escapeHtml(item.timestamp)}</span>` : ""}` : item.timestamp ? `<span>at ${escapeHtml(item.timestamp)}</span>` : ""}${item.contribution ? `<p>${escapeHtml(item.contribution)}</p>` : ""}</li>`;
}

/** An image the page may draw: prepared image data or a web link. Anything else (like an address on the owner's computer) isn't drawn. */
/** The owner's photo beside their name, when the page carries one as image data or a web link. */
function profilePhoto(url: string | undefined): string {
  const src = imageSource(url ?? "");
  return src ? `<img class="avatar" src="${escapeHtml(src)}" alt="">` : "";
}

function imageSource(url: string): string | null {
  return /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(url) || /^https?:\/\//i.test(url) ? url : null;
}

/** Where a story sits in its own job, so the featured story can link to it. */
function storyAnchor(roleId: string, achievementId: string): string {
  return `story-${roleId}-${achievementId}`;
}

const STORY_SIDES = [
  { side: "problem", heading: "The problem was real" },
  { side: "response", heading: "My part" },
] as const;

/** A story's sources are other people's words: each is labelled as outside material and links out. */
function renderStorySource(item: RelayStory["sources"][number]): string {
  const title = escapeHtml(item.title);
  const link = /^https?:\/\//i.test(item.url)
    ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer nofollow">Read the original</a>`
    : "";
  const meta = [item.outlet, item.publishedOn].filter(Boolean).map(escapeHtml).join(" · ");
  return `<li><b>${title}</b>${meta ? `<span>${meta}</span>` : ""}${item.quote ? `<q>${escapeHtml(item.quote)}</q>` : ""}${link ? `<span>Outside material: ${link}</span>` : ""}</li>`;
}

function renderStory(story: RelayStory, roles: RelayProjection["roles"], anchor: string | null): string {
  const home = story.fromRoleId ? roles.find((role) => role.id === story.fromRoleId) : undefined;
  const parts = [
    ["The problem", story.problem],
    ["What I did", story.action],
    ["The result", story.result],
  ] as const;
  const photos = (story.photos ?? [])
    .map((photo) => {
      const src = imageSource(photo.url);
      return src ? `<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(photo.caption || photo.when)}"><figcaption>${escapeHtml(photo.when === "before" ? "Before" : "After")}${photo.caption ? ` · ${escapeHtml(photo.caption)}` : ""}</figcaption></figure>` : "";
    })
    .join("");
  const sources = STORY_SIDES.map(({ side, heading }) => {
    const items = (story.sources ?? []).filter((item) => item.side === side);
    return items.length ? `<h4>${heading}</h4><ul class="evidence">${items.map(renderStorySource).join("")}</ul>` : "";
  }).join("");
  return `<details class="story"${anchor ? ` id="${escapeHtml(anchor)}"` : ""}><summary>Read the story</summary>
    <p class="story-title"><b>${escapeHtml(story.title)}</b>${story.date ? ` <span>${escapeHtml(story.date)}</span>` : ""}${story.checked ? "" : ` <span class="unchecked">Not checked yet</span>`}${home ? ` <span>from ${escapeHtml(home.title)} at ${escapeHtml(home.organization)}</span>` : ""}</p>
    ${parts.filter(([, text]) => text).map(([label, text]) => `<h4>${label}</h4><p>${escapeHtml(text)}</p>`).join("")}
    ${story.numbers?.length ? `<ul class="story-numbers">${story.numbers.map((n) => `<li><b>${escapeHtml(n.value)}</b> ${escapeHtml(n.label)}</li>`).join("")}</ul>` : ""}
    ${photos}${sources}</details>`;
}

/**
 * The story that leads the page, only when it is itself published on its home
 * job. It is drawn in two places, one shown at a time: at the top of the
 * history column on a wide screen, and before the map on a phone, where the
 * map moves above the history.
 */
function renderFeaturedStory(projection: RelayProjection, where: "wide" | "phone"): string {
  const featured = projection.featuredStory;
  if (!featured) return "";
  const role = projection.roles.find((item) => item.id === featured.roleId);
  const story = role?.stories?.find((item) => item.achievementId === featured.achievementId && !item.fromRoleId);
  if (!role || !story) return "";
  const lead = story.problem || story.action || story.result;
  return `<section class="featured featured-${where}" aria-label="Featured story"><h2>${escapeHtml(story.title || story.statement)}</h2><p>${escapeHtml(lead)}</p><p><a href="#${escapeHtml(storyAnchor(role.id, story.achievementId))}">See it in ${escapeHtml(role.title)} at ${escapeHtml(role.organization)}</a></p></section>`;
}

function renderTool(tool: NonNullable<RelayProjection["tools"]>[number]): string {
  const photo = imageSource(tool.photoUrl);
  return `<li>${photo ? `<img src="${escapeHtml(photo)}" alt="${escapeHtml(tool.name)}">` : ""}<div><b>${escapeHtml(tool.name)}</b>${tool.makerModel ? `<span>${escapeHtml(tool.makerModel)}</span>` : ""}${tool.facts.map((fact) => `<span>${escapeHtml(fact.label)}: ${escapeHtml(fact.value)}</span>`).join("")}</div></li>`;
}

function renderProjectionHtml(
  projection: RelayProjection,
  view: "list" | "journey",
  embed = false,
): string {
  const tools = projection.tools ?? [];
  const experience = projection.roles
    .map((role) => {
      const evidence = groupLinkedEvidence(role.achievements, role.linkedEvidence);
      // Pages published before stories existed have none.
      const placed = groupStories(role.achievements, role.stories);
      const usedHere = tools.filter((tool) => tool.roleIds.includes(role.id)).map((tool) => tool.name);
      return `<article class="role" data-role="${escapeHtml(role.id)}">
        <p class="span">${escapeHtml(role.span)}</p>
        <h2>${escapeHtml(role.title)}</h2>
        <p>${escapeHtml(role.organization)}</p>
        ${role.description ? `<p>${escapeHtml(role.description)}</p>` : ""}
        <ul>${evidence.achievements.map((claim, line) => { const own = placed.byLine[line]; return `<li>${escapeHtml(claim.statement)}${own ? renderStory(own, projection.roles, storyAnchor(role.id, own.achievementId)) : ""}${claim.evidence.length ? `<ul class="evidence">${claim.evidence.map(renderLinkedEvidence).join("")}</ul>` : ""}</li>`; }).join("")}${placed.extra.map((story) => `<li>${escapeHtml(story.statement)}${renderStory(story, projection.roles, story.fromRoleId ? null : storyAnchor(role.id, story.achievementId))}</li>`).join("")}</ul>
        ${evidence.other.length ? `<h3 class="evidence-title">Evidence</h3><ul class="evidence">${evidence.other.map(renderLinkedEvidence).join("")}</ul>` : ""}
        ${role.techStack.length ? `<p class="skills">${role.techStack.map(escapeHtml).join(" · ")}</p>` : ""}
        ${usedHere.length ? `<p class="skills">Tools: ${usedHere.map(escapeHtml).join(" · ")}</p>` : ""}
        ${role.growth ? `<p>${escapeHtml(role.growth)}</p>` : ""}
        ${role.departure ? `<p>${escapeHtml(role.departure)}</p>` : ""}
        ${role.schedule ? `<p class="skills">${escapeHtml(scheduleLine(role.schedule))}</p>` : ""}
        ${role.team ? `<p class="skills">${escapeHtml([role.team.department, role.team.size ? `Team of ${role.team.size}` : ""].filter(Boolean).join(" · "))}</p>` : ""}
        ${role.promotions?.length ? `<ul>${role.promotions.map((item) => `<li>Promoted to ${escapeHtml(item.title)} · ${escapeHtml(item.date)}</li>`).join("")}</ul>` : ""}
        ${role.skillsGained?.length ? `<p class="skills">Learned: ${role.skillsGained.map(escapeHtml).join(" · ")}</p>` : ""}
        ${role.benefits?.length ? `<p class="skills">${role.benefits.map(escapeHtml).join(" · ")}</p>` : ""}
        ${role.paidTimeOff ? `<p>${escapeHtml(role.paidTimeOff)}</p>` : ""}
        ${role.environment ? `<p>${escapeHtml(role.environment)}</p>` : ""}
        ${role.uniform ? `<p>${escapeHtml(role.uniform)}</p>` : ""}
        ${role.equipment?.length ? `<p class="skills">${role.equipment.map(escapeHtml).join(" · ")}</p>` : ""}
        ${role.workplaceRating != null ? `<p class="skills">Workplace ${role.workplaceRating}/5</p>` : ""}
        ${role.compensation?.amount != null ? `<p class="skills">${escapeHtml(String(role.compensation.amount))} ${escapeHtml(role.compensation.currency)} / ${escapeHtml(role.compensation.period)}</p>` : ""}
        ${role.milestones.map((moment) => `<div class="moment"><b>${escapeHtml(moment.title)}</b><span>${escapeHtml(moment.date)}</span><p>${escapeHtml(moment.detail)}</p></div>`).join("")}
        ${role.media.map((item) => { const src = item.kind === "photo" ? imageSource(item.url) : null; return src ? `<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(item.title)}"><figcaption>${escapeHtml(item.caption || item.title)}</figcaption></figure>` : ""; }).join("")}
      </article>`;
    })
    .join("");
  const mapPoints = projection.roles.flatMap((role) =>
    role.locations.map((location) => ({
      roleId: role.id,
      title: role.title,
      organization: role.organization,
      ...location,
    })),
  );
  const mapData = JSON.stringify(mapPoints).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en"${embed ? ' class="embed"' : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escapeHtml(projection.profile.displayName)} — ${escapeHtml(projection.targetRole)}</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
:root{color-scheme:dark;font-family:Geist Variable,system-ui,sans-serif;background:#090807;color:#e8e0d1}
*{box-sizing:border-box}body{margin:0;background:#090807}main{min-height:100vh}
header{display:flex;justify-content:space-between;gap:2rem;padding:1.5rem 2rem;border-bottom:1px solid #493b2d}
.who{display:flex;align-items:center;gap:1rem}.avatar{width:3.5rem;height:3.5rem;border-radius:50%;object-fit:cover;flex:none}
h1{font:italic clamp(2rem,5vw,4rem) Georgia,serif;margin:0}header p,.span,nav a{color:#b89772}
nav{display:flex;gap:1rem;align-items:end}a{color:#d8b68c}.shell{display:grid;grid-template-columns:minmax(20rem,38rem) 1fr;height:calc(100vh - 7rem)}
.history{overflow:auto;padding:1rem 2rem 4rem}.map{min-height:30rem}.role{padding:1.5rem 0;border-top:1px solid #302820}
.journey .role{border-left:1px solid #b89772;border-top:0;padding:0 0 2.5rem 1.5rem}
h2{font:italic 1.6rem Georgia,serif;margin:.3rem 0}p,li{line-height:1.65;color:#c9bdad}.skills{color:#d8b68c}
.moment{border-left:2px solid #6f563c;padding-left:.8rem;margin:.8rem 0}.moment span{margin-left:.6rem;color:#87735f;font-size:.75rem}
.evidence{list-style:none;padding:0;margin:.4rem 0 .8rem}.evidence li{border-left:2px solid #6f563c;padding-left:.8rem;margin:.5rem 0}
.evidence span{display:block;color:#87735f;font-size:.75rem}.evidence q{display:block;font-style:italic;color:#c9bdad}.evidence p{margin:.2rem 0}
.evidence-title{font:600 .75rem system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#b89772;margin:1rem 0 0}
.featured{border:1px solid #6f563c;padding:.8rem 1rem;margin:1rem 0}.featured h2{margin:0}.featured-phone{display:none}
details.story{margin:.4rem 0}details.story summary{cursor:pointer;color:#d8b68c}.story h4{font:600 .75rem system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#b89772;margin:.8rem 0 0}
.story p{margin:.2rem 0;overflow-wrap:anywhere}.story-title span{margin-left:.6rem;color:#87735f;font-size:.75rem}.story .unchecked{color:#d8b68c}
.story-numbers{display:flex;flex-wrap:wrap;gap:.4rem 1.2rem;list-style:none;padding:0}.story img{max-width:100%;height:auto}
figure{margin:1rem 0}figure img{width:100%;max-height:18rem;object-fit:cover}figcaption{color:#87735f;font-size:.75rem}
.tools{display:grid;grid-template-columns:repeat(auto-fill,minmax(10rem,1fr));gap:.8rem;list-style:none;padding:0}.tools li{border:1px solid #302820}
.tools img{display:block;width:100%;height:8rem;object-fit:cover}.tools div{padding:.5rem .65rem .7rem}.tools span{display:block;color:#87735f;font-size:.75rem;line-height:1.5}
@media(max-width:800px){header{display:block}.shell{display:flex;flex-direction:column;height:auto}.map{order:-1;height:48vh}.history{overflow:visible}.featured-wide{display:none}.featured-phone{display:block;order:-2;margin:1rem}}
html.embed,html.embed body{height:100%;overflow:hidden}
html.embed main{display:flex;flex-direction:column;height:100%;min-height:0}
html.embed header{flex:none;padding:.7rem 1rem;gap:1rem}
html.embed h1{font-size:clamp(1.4rem,4vw,2.2rem)}
html.embed .shell{flex:1;height:auto;min-height:0}
html.embed .history{overflow:auto}
html.embed .map{min-height:0;height:100%}
@media(max-width:800px){html.embed .shell{height:100%;overflow:hidden}html.embed .map{flex:none;height:42%;min-height:8rem}html.embed .history{flex:1;min-height:0;overflow:auto}}
</style></head><body><main class="${view}">
<header><div class="who">${profilePhoto(projection.profile.photoUrl)}<div><h1>${escapeHtml(projection.profile.displayName)}</h1><p>${escapeHtml(projection.targetRole || projection.profile.headline)}</p></div></div>
<nav><a href="?view=list${embed ? "&embed=1" : ""}">List</a><a href="?view=journey${embed ? "&embed=1" : ""}">Journey</a></nav></header>
<div class="shell">${renderFeaturedStory(projection, "phone")}<section class="history">${projection.profile.bio ? `<p>${escapeHtml(projection.profile.bio)}</p>` : ""}
${renderFeaturedStory(projection, "wide")}
${experience}
${projection.skills.length ? `<section><h2>Skills</h2><p class="skills">${projection.skills.map(escapeHtml).join(" · ")}</p></section>` : ""}
${tools.length ? `<section><h2>Tools</h2><ul class="tools">${tools.map(renderTool).join("")}</ul></section>` : ""}
</section><div id="map" class="map" aria-label="Interactive career map"></div></div>
</main><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
const points=${mapData};const map=L.map('map',{zoomControl:true}).setView(points.length?[points[0].latitude,points[0].longitude]:[39.95,-75.16],7);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap'}).addTo(map);
const esc=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const bounds=[];for(const point of points){const marker=L.marker([point.latitude,point.longitude]).addTo(map).bindPopup('<b>'+esc(point.title)+'</b><br>'+esc(point.organization)+'<br>'+esc(point.label));bounds.push([point.latitude,point.longitude]);marker.on('click',()=>{document.querySelector('[data-role="'+CSS.escape(point.roleId)+'"]')?.scrollIntoView({behavior:'smooth'});fetch('/r/${encodeURIComponent(projection.slug)}/events',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({eventType:'section',section:'role:'+point.roleId})});});}if(bounds.length>1)map.fitBounds(bounds,{padding:[40,40]});
addEventListener('resize',()=>map.invalidateSize());
requestAnimationFrame(()=>{map.invalidateSize();if(bounds.length>1)map.fitBounds(bounds,{padding:[24,24]});});
</script></body></html>`;
}

function renderAccessRequestHtml(slug: string): string {
  const safeSlug = escapeHtml(slug);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Request access</title><style>:root{color-scheme:dark;font-family:Geist Variable,system-ui,sans-serif;background:#090807;color:#e8e0d1}body{margin:0;display:grid;min-height:100vh;place-items:center}main{width:min(32rem,calc(100% - 2rem))}h1{font:italic 3rem Georgia,serif;margin:0 0 1rem}p{color:#c9bdad;line-height:1.6}form{display:grid;gap:1rem;margin-top:2rem}input,textarea{padding:.8rem;border:1px solid #493b2d;background:#0f0c09;color:#e8e0d1;font:inherit}button{justify-self:start;padding:.8rem 1.1rem;border:0;background:#b89772;color:#090807;font-weight:700}#status{color:#d8b68c}</style></head>
<body><main><h1>Request access</h1><p>This career map is shared with approved viewers. Introduce yourself and the owner can issue a time-limited link.</p>
<form id="request"><input name="name" required placeholder="Your name"><input name="email" type="email" required placeholder="Work email"><textarea name="message" rows="4" placeholder="Why you would like access"></textarea><button>Send request</button></form><p id="status" role="status"></p></main>
<script>document.querySelector('#request').addEventListener('submit',async event=>{event.preventDefault();const form=new FormData(event.target);const response=await fetch('/r/${safeSlug}/requests',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(Object.fromEntries(form))});document.querySelector('#status').textContent=response.ok?'Request sent.':'Could not send this request.';if(response.ok)event.target.reset();});</script></body></html>`;
}

function isOwner(header: string | undefined, token: string): boolean {
  if (!header?.startsWith("Bearer ") || !token) return false;
  const provided = Buffer.from(header.slice(7));
  const expected = Buffer.from(token);
  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  );
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/** "Full-time · Overnight · 40 hrs/week · Hybrid, 3 days on site". */
function scheduleLine(schedule: { type?: string; shift: string; hoursPerWeek: number | null; workMode: string; daysOnSite?: number | null }): string {
  const type = schedule.type && schedule.type in SCHEDULE_TYPE_LABEL ? SCHEDULE_TYPE_LABEL[schedule.type as keyof typeof SCHEDULE_TYPE_LABEL] : "";
  const mode = WORK_MODE_LABEL[schedule.workMode as keyof typeof WORK_MODE_LABEL] ?? schedule.workMode;
  const where = schedule.workMode === "hybrid" && schedule.daysOnSite ? `${mode}, ${schedule.daysOnSite} days on site` : mode;
  return [type, schedule.shift, schedule.hoursPerWeek ? `${schedule.hoursPerWeek} hrs/week` : "", where].filter(Boolean).join(" · ");
}
