import { describe, expect, it } from "vitest";
import { limitProjection } from "./access";
import { PUBLIC_PHOTO_MAX, PUBLIC_PHOTOS_TOTAL_MAX, careerPageTools, embedPublicPhotos, photosLeftOutNote, publicPhotoJobs, publishesProfilePhoto } from "./career-page";
import type { PersonalTool } from "./personal-tools";
import { describeRelayChanges } from "./projection";
import { EMPTY_WORK_MAP_DETAILS, buildWorkMapSnapshot, type WorkMapPublishSection, type WorkMapRole } from "./work-map";

const JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

const tool = (fields: Partial<PersonalTool>): PersonalTool => ({
  id: "t1",
  name: "Drill",
  category: "tool",
  ownership: "mine",
  maker: "Makita",
  model: "XFD131",
  serial: "SN-SECRET-1",
  condition: "good",
  skill: 4,
  acquired: "2023-04",
  paid: 159,
  worth: 120,
  keptAt: "Garage shelf B",
  tags: ["secret-tag"],
  notes: "Spare battery in the blue bag",
  draft: false,
  roleIds: ["r1"],
  kitIds: ["k1"],
  onCareerPage: true,
  photos: [
    { id: "p1", url: "/api/tools/t1/photos/p1", cover: false, framing: { rotation: 0, flipH: false, flipV: false, zoom: 1, focusX: 50, focusY: 50 } },
    { id: "p2", url: "/api/tools/t1/photos/p2", cover: true, framing: { rotation: 90, flipH: false, flipV: false, zoom: 1, focusX: 50, focusY: 50 } },
  ],
  createdAt: "",
  updatedAt: "",
  ...fields,
});

const role = (fields: Partial<WorkMapRole> = {}): WorkMapRole => ({
  id: "r1",
  kind: "job",
  title: "Electrician",
  organization: "Giants Direct",
  locationLabel: "",
  startDate: "2020-01",
  endDate: "",
  isCurrent: false,
  description: "",
  achievements: [],
  factId: null,
  factVersion: null,
  evidenceIds: [],
  claims: [],
  locations: [],
  media: [
    { id: "m1", kind: "photo", title: "Panel", url: "/api/work-map/media/m1", caption: "", isPublic: true },
    { id: "m2", kind: "photo", title: "Linked", url: "https://example.com/a.jpg", caption: "", isPublic: true },
    { id: "m3", kind: "attachment", title: "Local file", url: "/api/work-map/media/m3", caption: "", isPublic: true },
    { id: "m4", kind: "photo", title: "Private", url: "/api/work-map/media/m4", caption: "", isPublic: false },
  ],
  linkedEvidence: [],
  details: structuredClone(EMPTY_WORK_MAP_DETAILS),
  ...fields,
});

function snapshot(options: { sections?: WorkMapPublishSection[]; tools?: PersonalTool[]; visibility?: "unlisted" | "anonymous" | "stealth"; avatarUrl?: string | null } = {}) {
  return buildWorkMapSnapshot({
    id: "s1",
    occupantId: "local",
    profile: { fullName: "Sory Kaba", headline: "", city: "", state: "", bio: "", linkedinUrl: "", githubUrl: "", portfolioUrl: "", avatarUrl: options.avatarUrl ?? null },
    roles: [role()],
    skills: [],
    tools: options.tools ?? [tool({})],
    settings: {
      slug: "sory",
      targetRole: "",
      theme: "dark",
      visibility: options.visibility ?? "unlisted",
      sections: options.sections ?? ["history", "media", "tools"],
      hideCurrentEmployer: false,
      showExactLocations: false,
      expiresAt: null,
    },
    sourceFingerprint: "f",
    createdAt: "2026-11-27T00:00:00.000Z",
  });
}

describe("tools on the career page", () => {
  it("shows chosen tools with only what an employer sees", () => {
    const page = snapshot();
    expect(page.tools).toEqual([
      {
        id: "t1",
        name: "Drill",
        makerModel: "Makita · XFD131",
        facts: [
          { label: "How well I use it", value: "4 of 5" },
          { label: "Used at", value: "Giants Direct" },
        ],
        roleIds: ["r1"],
        photoUrl: "/api/tools/t1/photos/p2",
        photoFraming: { rotation: 90, flipH: false, flipV: false, zoom: 1, focusX: 50, focusY: 50 },
      },
    ]);
    const text = JSON.stringify(page.tools);
    for (const secret of ["SN-SECRET-1", "159", "120", "Garage shelf B", "secret-tag", "blue bag", "k1", "2023-04"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("leaves out tools not switched on, drafts, and every tool when the section is off", () => {
    expect(snapshot({ tools: [tool({ onCareerPage: false }), tool({ id: "t2", draft: true })] }).tools).toEqual([]);
    expect(snapshot({ sections: ["history", "media"] }).tools).toEqual([]);
  });

  it("names where it was used as the page names the job", () => {
    expect(snapshot({ visibility: "anonymous" }).tools?.[0]?.facts).toContainEqual({ label: "Used at", value: "Verified organization" });
    // Without career history on the page, a tool isn't tied to jobs.
    const noHistory = snapshot({ sections: ["tools"] }).tools?.[0];
    expect(noHistory?.roleIds).toEqual([]);
    expect(noHistory?.facts.some((fact) => fact.label === "Used at")).toBe(false);
  });

  it("a link that doesn't open Tools shows none", () => {
    const page = snapshot();
    expect(limitProjection(page, ["history"]).tools).toEqual([]);
    expect(limitProjection(page, ["history", "tools"]).tools).toHaveLength(1);
    expect(limitProjection({ ...page, tools: undefined }, ["tools"]).tools).toEqual([]);
  });

  it("a link without career history doesn't say where a tool was used", () => {
    const [shown] = limitProjection(snapshot(), ["tools"]).tools ?? [];
    expect(shown?.roleIds).toEqual([]);
    expect(JSON.stringify(shown)).not.toContain("Giants Direct");
    expect(shown?.facts).toContainEqual({ label: "How well I use it", value: "4 of 5" });
  });

  it("notes when the shown tools change", () => {
    const before = snapshot();
    const after = snapshot({ tools: [tool({ name: "Hammer drill" })] });
    expect(describeRelayChanges(before, after)).toContain("Tools updated");
    expect(describeRelayChanges(before, snapshot())).not.toContain("Tools updated");
    expect(describeRelayChanges({ ...before, tools: undefined }, { ...before, tools: [] })).not.toContain("Tools updated");
  });

  it("careerPageTools reads covers, or the first photo", () => {
    const [shown] = careerPageTools([tool({ photos: [{ ...tool({}).photos[0]!, cover: false }] })], []);
    expect(shown?.photoUrl).toBe("/api/tools/t1/photos/p1");
    expect(careerPageTools([tool({ photos: [] })], [])[0]?.photoUrl).toBe("");
  });
});

describe("embedding photos", () => {
  it("lists the photos the browser should prepare: local role photos and tool covers", () => {
    expect(publicPhotoJobs(snapshot())).toEqual([
      { key: "media:m1", url: "/api/work-map/media/m1", framing: null },
      { key: "tool:t1", url: "/api/tools/t1/photos/p2", framing: { rotation: 90, flipH: false, flipV: false, zoom: 1, focusX: 50, focusY: 50 } },
    ]);
  });

  it("puts prepared photos in, keeps web links, and drops every local address", () => {
    const done = embedPublicPhotos(snapshot(), { "media:m1": JPEG, "tool:t1": JPEG, "media:nope": JPEG });
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    const media = done.value.roles[0]!.media;
    expect(media.map((item) => [item.id, item.url])).toEqual([
      ["m1", JPEG],
      ["m2", "https://example.com/a.jpg"],
    ]);
    expect(done.value.tools?.[0]?.photoUrl).toBe(JPEG);
    expect(done.value.tools?.[0]).not.toHaveProperty("photoFraming");
    expect(JSON.stringify(done.value)).not.toContain("/api/");
  });

  it("leaves off a photo that wasn't prepared, or isn't JPEG data", () => {
    const done = embedPublicPhotos(snapshot(), {
      "media:m1": "data:image/svg+xml;base64,PHN2Zz4=",
      "tool:t1": `${JPEG}"><script>`,
    });
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.value.roles[0]!.media.map((item) => item.id)).toEqual(["m2"]);
    expect(done.value.tools?.[0]?.photoUrl).toBe("");
    expect(embedPublicPhotos(snapshot(), undefined).ok).toBe(true);
  });

  it("names each photo it left off", () => {
    const done = embedPublicPhotos(snapshot(), { "tool:t1": JPEG });
    expect(done.ok && done.leftOut).toEqual(["Panel (Giants Direct)"]);
    const none = embedPublicPhotos(snapshot(), {});
    expect(none.ok && none.leftOut).toEqual(["Panel (Giants Direct)", "Drill"]);
    expect(embedPublicPhotos(snapshot(), { "media:m1": JPEG, "tool:t1": JPEG }).ok && embedPublicPhotos(snapshot(), { "media:m1": JPEG, "tool:t1": JPEG })).toMatchObject({ leftOut: [] });
  });

  it("says which photos were left off, in a line", () => {
    expect(photosLeftOutNote([])).toBe("");
    expect(photosLeftOutNote(["Drill"])).toBe("1 photo couldn't be added: Drill.");
    expect(photosLeftOutNote(["Panel (Giants Direct)", "Drill"])).toBe("2 photos couldn't be added: Panel (Giants Direct), Drill.");
    const many = ["a", "b", "c", "d", "e", "f"];
    expect(photosLeftOutNote(many)).toBe("6 photos couldn't be added: a, b, c, d, and 2 more.");
  });

  it("leaves off a photo whose data isn't a JPEG, whatever it's labelled", () => {
    for (const fake of ["data:image/jpeg;base64,QQ==", "data:image/jpeg;base64,iVBORw0KGgo=", "data:image/jpeg;base64,/9g="]) {
      const done = embedPublicPhotos(snapshot(), { "media:m1": fake, "tool:t1": JPEG });
      expect(done.ok && done.value.roles[0]!.media.map((item) => item.id)).toEqual(["m2"]);
      expect(done.ok && done.leftOut.length).toBe(1);
    }
  });

  it("leaves off a photo that's too big, and refuses too much in all", () => {
    const big = `data:image/jpeg;base64,${"A".repeat(PUBLIC_PHOTO_MAX)}`;
    const one = embedPublicPhotos(snapshot(), { "media:m1": big });
    expect(one.ok && one.value.roles[0]!.media.map((item) => item.id)).toEqual(["m2"]);

    const tools = Array.from({ length: 30 }, (_, i) => tool({ id: `t${i}` }));
    const near = `data:image/jpeg;base64,/9j/${"A".repeat(PUBLIC_PHOTO_MAX - 44)}`;
    const photos = Object.fromEntries(tools.map((item) => [`tool:${item.id}`, near]));
    expect(30 * near.length).toBeGreaterThan(PUBLIC_PHOTOS_TOTAL_MAX);
    expect(embedPublicPhotos(snapshot({ tools }), photos)).toEqual({ ok: false, error: "photos-too-large" });
  });

  it("refuses photos that aren't a list of names and images", () => {
    expect(embedPublicPhotos(snapshot(), ["x"])).toEqual({ ok: false, error: "photos-invalid" });
    expect(embedPublicPhotos(snapshot(), { "media:m1": 5 })).toEqual({ ok: false, error: "photos-invalid" });
  });
});

describe("the profile photo on the career page", () => {
  it("shows the owner's photo with the profile, unless the page hides who they are", () => {
    expect(snapshot({ sections: ["profile"], avatarUrl: "/api/profile/avatar" }).profile.photoUrl).toBe("/api/profile/avatar");
    expect(snapshot({ sections: ["profile"] }).profile.photoUrl).toBe("");
    expect(snapshot({ sections: ["history"], avatarUrl: "/api/profile/avatar" }).profile.photoUrl).toBe("");
    expect(snapshot({ sections: ["profile"], visibility: "anonymous", avatarUrl: "/api/profile/avatar" }).profile.photoUrl).toBe("");
    expect(snapshot({ sections: ["profile"], visibility: "stealth", avatarUrl: "/api/profile/avatar" }).profile.photoUrl).toBe("");
  });

  it("prepares it like every other photo, and names it when it's left off", () => {
    const page = snapshot({ sections: ["profile"], avatarUrl: "/api/profile/avatar" });
    expect(publicPhotoJobs(page)).toContainEqual({ key: "profile:photo", url: "/api/profile/avatar", framing: null });
    const done = embedPublicPhotos(page, { "profile:photo": JPEG });
    expect(done.ok && done.value.profile.photoUrl).toBe(JPEG);
    const missing = embedPublicPhotos(page, {});
    expect(missing.ok && missing.value.profile.photoUrl).toBe("");
    expect(missing.ok && missing.leftOut).toEqual(["Your profile photo"]);
  });

  it("a link that doesn't open the profile shows no photo", () => {
    const page = snapshot({ sections: ["profile", "history"], avatarUrl: "/api/profile/avatar" });
    expect(limitProjection(page, ["history"]).profile.photoUrl).toBe("");
    expect(limitProjection(page, ["profile"]).profile.photoUrl).toBe("/api/profile/avatar");
  });

  it("says when the page carries the photo, in one place", () => {
    const settings = { visibility: "unlisted" as const, sections: ["profile" as const] };
    expect(publishesProfilePhoto(settings, "/api/profile/avatar")).toBe(true);
    expect(publishesProfilePhoto(settings, null)).toBe(false);
    expect(publishesProfilePhoto({ ...settings, visibility: "anonymous" }, "/api/profile/avatar")).toBe(false);
    expect(publishesProfilePhoto({ ...settings, sections: ["history"] }, "/api/profile/avatar")).toBe(false);
  });
});

describe("dates on the career page", () => {
  it("each job carries its own start and end, and a lone date says which it is", () => {
    const page = (dates: Partial<WorkMapRole>) =>
      buildWorkMapSnapshot({
        id: "s1",
        occupantId: "local",
        profile: { fullName: "Sory Kaba", headline: "", city: "", state: "", bio: "", linkedinUrl: "", githubUrl: "", portfolioUrl: "" },
        roles: [role(dates)],
        skills: [],
        settings: { slug: "sory", targetRole: "", theme: "dark", visibility: "unlisted", sections: ["history"], hideCurrentEmployer: false, showExactLocations: false, expiresAt: null },
        sourceFingerprint: "f",
        createdAt: "",
      }).roles[0]!;
    expect(page({ startDate: "2020-01-01", endDate: "2022-03-01" })).toMatchObject({ startDate: "2020-01", endDate: "2022-03", isCurrent: false, span: "2020-01 — 2022-03" });
    expect(page({ startDate: "", endDate: "2017-01-01" })).toMatchObject({ startDate: "", endDate: "2017-01", span: "— 2017-01" });
    expect(page({ startDate: "2017-01-01", endDate: "" })).toMatchObject({ startDate: "2017-01", endDate: "", span: "2017-01 —" });
    expect(page({ startDate: "", endDate: "", isCurrent: true })).toMatchObject({ isCurrent: true, span: "— Present" });
  });
});

describe("story photos on the career page", () => {
  it("take the prepared copy of their job photo, keep web links, and drop what wasn't prepared", () => {
    const base = snapshot();
    const story = (urls: string[]) => ({
      achievementId: "a1", statement: "", title: "", date: "", problem: "p", action: "a", result: "r", numbers: [], sources: [], checked: true,
      photos: urls.map((url) => ({ url, caption: "", when: "after" as const })),
    });
    const page = { ...base, roles: [{ ...base.roles[0]!, stories: [story(["/api/work-map/media/m1", "https://example.com/a.jpg", "/api/work-map/media/other"])] }] };
    const done = embedPublicPhotos(page, { "media:m1": JPEG });
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.value.roles[0]!.stories![0]!.photos.map((item) => item.url)).toEqual([JPEG, "https://example.com/a.jpg"]);
    expect(JSON.stringify(done.value)).not.toContain("/api/");
    const none = embedPublicPhotos(page, {});
    if (none.ok) expect(none.value.roles[0]!.stories![0]!.photos.map((item) => item.url)).toEqual(["https://example.com/a.jpg"]);
  });
});

describe("stories through a link that opens only some sections", () => {
  const withStory = () => {
    const page = snapshot({ sections: ["history", "media", "evidence", "stories"] });
    const source = { id: "e1", url: "https://news.example/a", title: "Piece", outlet: "News", kind: "article", credit: "about-my-work", publishedOn: "", quote: "", isPublic: true, pin: null, side: "problem" as const };
    const story = {
      achievementId: "a1",
      statement: "Fixed the hinge",
      title: "",
      date: "",
      problem: "Doors jammed.",
      action: "Swapped it.",
      result: "No jams.",
      numbers: [],
      photos: [{ url: "data:image/jpeg;base64,AAAA", caption: "Before", when: "before" as const }],
      sources: [source],
      checked: true,
    };
    return { ...page, roles: page.roles.map((role) => ({ ...role, stories: [story] })), featuredStory: { roleId: "r1", achievementId: "a1" } } as unknown as typeof page;
  };

  it("shows no story, and none featured, unless the link opens stories", () => {
    const limited = limitProjection(withStory(), ["history", "media", "evidence"]);
    expect(limited.roles[0]!.stories).toEqual([]);
    expect(limited.featuredStory).toBeUndefined();
    expect(JSON.stringify(limited)).not.toContain("Doors jammed.");
  });

  it("shows a story's photos only with photos open, and its sources only with evidence open", () => {
    const all = limitProjection(withStory(), ["history", "media", "evidence", "stories"]).roles[0]!.stories[0]!;
    expect(all.photos).toHaveLength(1);
    expect(all.sources).toHaveLength(1);
    const bare = limitProjection(withStory(), ["history", "stories"]);
    expect(bare.roles[0]!.stories[0]).toMatchObject({ problem: "Doors jammed.", photos: [], sources: [] });
    expect(bare.featuredStory).toEqual({ roleId: "r1", achievementId: "a1" });
  });
});
