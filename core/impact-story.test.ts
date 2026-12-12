import { describe, expect, it } from "vitest";
import { STORY_LIMITS, matchStoryRequest, mentionsStory, cleanStory, parseStoryDraft, prepareStory, storyHash, storyReady, storySide, storySourceGroups, storyState, type AchievementStory } from "./impact-story";

const story = (over: Partial<AchievementStory> = {}): AchievementStory => ({
  problem: "Orders were late.",
  action: "I rebuilt the queue.",
  result: "Orders went out on time.",
  numbers: [{ value: "40%", label: "faster" }],
  photos: [{ mediaId: "m1", when: "before", caption: "The old floor" }],
  alsoOn: ["b"],
  featured: false,
  check: null,
  ...over,
});

const hashInput = (over: Record<string, unknown> = {}) => ({
  title: "Queue rebuild",
  statement: "Rebuilt the queue",
  date: "2024-03",
  story: story(),
  photosPublic: { m1: true },
  sources: [{ title: "Report", outlet: "Daily", publishedOn: "2024-04-01", quote: "Fast now", side: "response" as const }],
  ...over,
});

describe("impact story rules", () => {
  it("is ready only when the problem, what I did and the result are written", () => {
    expect(storyReady(story())).toBe(true);
    expect(storyReady(story({ problem: "   " }))).toBe(false);
    expect(storyReady(story({ action: "" }))).toBe(false);
    expect(storyReady(story({ result: "\n" }))).toBe(false);
    expect(storyReady(story({ numbers: [], photos: [] }))).toBe(true);
  });

  it("reads a pin without a side as my part", () => {
    expect(storySide(null)).toBe("response");
    expect(storySide({})).toBe("response");
    expect(storySide({ side: "x" })).toBe("response");
    expect(storySide({ side: "problem" })).toBe("problem");
  });

  it("asks again when the story or its achievement changes, but not for featuring", () => {
    const base = storyHash(hashInput());
    expect(storyHash(hashInput())).toBe(base);
    const changed = [
      hashInput({ statement: "Other" }),
      hashInput({ title: "Other" }),
      hashInput({ date: "2024-04" }),
      hashInput({ story: story({ problem: "Other" }) }),
      hashInput({ story: story({ numbers: [{ value: "41%", label: "faster" }] }) }),
      hashInput({ story: story({ photos: [{ mediaId: "m1", when: "before", caption: "Other" }] }) }),
      hashInput({ story: story({ alsoOn: ["c"] }) }),
      hashInput({ photosPublic: { m1: false } }),
      hashInput({ sources: [{ title: "Report", outlet: "Daily", publishedOn: "2024-04-01", quote: "Other", side: "response" }] }),
      hashInput({ sources: [{ title: "Report", outlet: "Daily", publishedOn: "2024-04-01", quote: "Fast now", side: "problem" }] }),
    ];
    for (const input of changed) expect(storyHash(input)).not.toBe(base);
    expect(storyHash(hashInput({ story: story({ featured: true }) }))).toBe(base);
    expect(storyHash(hashInput({ story: story({ check: { hash: "x", decision: "confirmed", at: "now" } }) }))).toBe(base);
    expect(storyHash(hashInput({ story: story({ unmatched: true }) }))).toBe(base);
  });

  it("drops jobs and photos that are gone", () => {
    const cleaned = cleanStory(
      story({
        alsoOn: ["home", "b", "gone"],
        photos: [
          { mediaId: "m1", when: "before", caption: "" },
          { mediaId: "missing", when: "after", caption: "" },
        ],
      }),
      new Set(["home", "b"]),
      new Set(["m1"]),
      "home",
    );
    expect(cleaned.alsoOn).toEqual(["b"]);
    expect(cleaned.photos.map((photo) => photo.mediaId)).toEqual(["m1"]);
  });

  it("keeps the other jobs in one order, so ticking one off and on again changes nothing", () => {
    const first = prepareStory({ problem: "a", action: "b", result: "c", alsoOn: ["job-b", "job-a"] });
    const again = prepareStory({ problem: "a", action: "b", result: "c", alsoOn: ["job-a", "job-b"] });
    expect(first.ok && first.value.alsoOn).toEqual(["job-a", "job-b"]);
    const hashOf = (story: AchievementStory) => storyHash({ title: "", statement: "s", date: "", story, photosPublic: {}, sources: [] });
    expect(first.ok && again.ok && hashOf(first.value) === hashOf(again.value)).toBe(true);
  });

  it("refuses a story that is too long or malformed", () => {
    expect(prepareStory({ problem: "x".repeat(4001), action: "", result: "" })).toEqual({ ok: false, error: "story-too-long" });
    expect(prepareStory("nope")).toEqual({ ok: false, error: "story-invalid" });
    expect(prepareStory(null)).toEqual({ ok: false, error: "story-invalid" });
    const result = prepareStory({
      problem: " a ",
      action: "b",
      result: "c",
      numbers: [{ value: "1", label: "x" }, { value: " ", label: "gone" }],
      check: { hash: "h", decision: "confirmed", at: "t" },
      unmatched: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.problem).toBe("a");
      expect(result.value.numbers).toEqual([{ value: "1", label: "x" }]);
      expect(result.value.check).toBeNull();
      expect(result.value.unmatched).toBeUndefined();
    }
  });
});

describe("a story draft from the assistant", () => {
  const reply = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ problem: "Returns were piling up.", action: "I changed the intake.", result: "Fewer came back.", numbers: [], sides: [], questions: [], ...over });

  it("drops a number the material doesn't contain", () => {
    const parsed = parseStoryDraft(
      reply({ numbers: [{ value: "40%", label: "fewer returns" }, { value: "60%", label: "made up" }] }),
      "returns fell 40%",
      [],
    );
    expect(parsed).toMatchObject({ ok: true });
    if (parsed.ok) expect(parsed.value.numbers).toEqual([{ value: "40%", label: "fewer returns" }]);
  });

  it("matches a number through currency signs and thousands separators, but not inside a longer number", () => {
    const parsed = parseStoryDraft(
      reply({ numbers: [{ value: "$1,200", label: "saved" }, { value: "40", label: "inside 140" }] }),
      "It saved 1200 dollars in 140 days",
      [],
    );
    if (!parsed.ok) throw new Error("unreadable");
    expect(parsed.value.numbers.map((number) => number.value)).toEqual(["$1,200"]);
  });

  it("reads a fenced reply and drops sides for unknown sources", () => {
    const text = "```json\n" + reply({ sides: [{ evidenceId: "e1", side: "problem" }, { evidenceId: "zzz", side: "response" }, { evidenceId: "e1", side: "odd" }], questions: ["How many?", 3] }) + "\n```";
    const parsed = parseStoryDraft(text, "", ["e1"]);
    if (!parsed.ok) throw new Error("unreadable");
    expect(parsed.value.sides).toEqual([{ evidenceId: "e1", side: "problem" }]);
    expect(parsed.value.questions).toEqual(["How many?"]);
  });

  it("says it couldn't draft when the reply isn't the expected JSON", () => {
    for (const text of ["Sure, here is a story!", "[]", "null", JSON.stringify({ problem: "x", action: "y" }), JSON.stringify({ problem: "x", action: 2, result: "z" })]) {
      expect(parseStoryDraft(text, "", [])).toEqual({ ok: false, error: "draft-unreadable" });
    }
  });

  const kept = (numbers: Array<{ value: string; label: string }>, material: string) => {
    const parsed = parseStoryDraft(reply({ numbers }), material, []);
    if (!parsed.ok) throw new Error("unreadable");
    return parsed.value.numbers.map((number) => number.value);
  };

  it("doesn't let labels or the parts of a date vouch for a small number", () => {
    // The material is only what the owner wrote: no "Source 2", but a date.
    expect(kept([{ value: "2", label: "teams" }, { value: "01", label: "x" }, { value: "2024", label: "year" }], "Started 2024-01-01 on the desk")).toEqual(["2024"]);
  });

  it("keeps the unit: a percent is not days, and a million is not a billion", () => {
    expect(kept([{ value: "40%", label: "" }], "It took 40 days")).toEqual([]);
    expect(kept([{ value: "$40", label: "" }], "It took 40 days")).toEqual([]);
    expect(kept([{ value: "$3m", label: "" }], "worth 3 billion")).toEqual([]);
    expect(kept([{ value: "$3m", label: "" }], "worth $3 million")).toEqual(["$3m"]);
    expect(kept([{ value: "40%", label: "" }], "down 40 percent")).toEqual(["40%"]);
    // A bare figure claims less, so any unit in the material backs it.
    expect(kept([{ value: "40", label: "" }], "down 40%")).toEqual(["40"]);
  });

  it("removes a sentence with an invented figure and asks about it, keeping supported ones", () => {
    const parsed = parseStoryDraft(reply({ result: "Returns fell 75%. Customers were happier. Orders rose 40%." }), "orders rose 40%", []);
    if (!parsed.ok) throw new Error("unreadable");
    expect(parsed.value.result).toBe("Customers were happier. Orders rose 40%.");
    expect(parsed.value.questions.join(" ")).not.toContain("75");
    expect(parsed.value.questions).toEqual(["What was the figure in: Returns fell …?"]);
  });

  it("keeps the blank in a long question and never repeats the invented figure", () => {
    const long = "We changed the intake desk, the shelves, the labels, the forms, the routes and the weekend rota for the whole warehouse and then returns fell by 75% across all of the regions we served that year.";
    const parsed = parseStoryDraft(reply({ action: long }), "", []);
    if (!parsed.ok) throw new Error("unreadable");
    expect(parsed.value.action).toBe("");
    expect(parsed.value.questions[0]).toContain("…");
    expect(parsed.value.questions[0]).not.toContain("75");
  });

  it("leaves out a number whose label brings in an unsupported figure", () => {
    const parsed = parseStoryDraft(
      reply({ numbers: [{ value: "40%", label: "of 300 customers across 12 teams" }, { value: "40%", label: "fewer returns" }] }),
      "returns fell 40%",
      [],
    );
    if (!parsed.ok) throw new Error("unreadable");
    expect(parsed.value.numbers).toEqual([{ value: "40%", label: "fewer returns" }]);
    expect(parsed.value.questions).toEqual(["What was the figure in: of … customers across … teams?"]);
  });

  it("blanks an unsupported figure in the model's own questions", () => {
    const parsed = parseStoryDraft(reply({ questions: ["Was it really 75% or 40%?"] }), "fell 40%", []);
    if (!parsed.ok) throw new Error("unreadable");
    expect(parsed.value.questions).toEqual(["Was it really … or 40%?"]);
  });

  it("checks a figure glued to letters, and lets the same token in the material vouch", () => {
    const parsed = parseStoryDraft(reply({ result: "Throughput went up x10. Sales grew in Q3. We moved to v2." }), "Sales grew in Q3", []);
    if (!parsed.ok) throw new Error("unreadable");
    expect(parsed.value.result).toBe("Sales grew in Q3.");
    expect(parsed.value.questions).toHaveLength(2);
  });

  it("asks about removed sentences before the model's own questions, and never cuts them off", () => {
    const own = Array.from({ length: 10 }, (_, n) => "Own question " + n + "?");
    const parsed = parseStoryDraft(reply({ result: "It rose 91%.", questions: own }), "", []);
    if (!parsed.ok) throw new Error("unreadable");
    expect(parsed.value.questions[0]).toBe("What was the figure in: It rose …?");
    expect(parsed.value.questions).toHaveLength(10);
  });

  it("treats a suffix glued to the digits as part of the figure", () => {
    const up = (material: string) => {
      const parsed = parseStoryDraft(reply({ result: "Up 10x." }), material, []);
      if (!parsed.ok) throw new Error("unreadable");
      return parsed.value;
    };
    const removed = up("10 people");
    expect(removed.result).toBe("");
    expect(removed.questions).toEqual(["What was the figure in: Up …?"]);
    expect(up("sales grew 10x").result).toBe("Up 10x.");
    expect(kept([{ value: "10x", label: "" }], "10 people")).toEqual([]);
    expect(kept([{ value: "10x", label: "" }], "grew 10x")).toEqual(["10x"]);
  });

  it("lets a date back only what it says", () => {
    const launched = (material: string, claim = "Launched on 2024-07-15.") => {
      const parsed = parseStoryDraft(reply({ action: claim }), material, []);
      if (!parsed.ok) throw new Error("unreadable");
      return parsed.value.action;
    };
    expect(launched("in 2024")).toBe("");
    expect(launched("2024-07-15")).toBe("Launched on 2024-07-15.");
    expect(launched("2024-07-15", "Launched in 2024-07.")).toBe("Launched in 2024-07.");
    expect(launched("2024-07-15", "Launched in 2024.")).toBe("Launched in 2024.");
    expect(launched("2024-07", "Launched on 2024-07-15.")).toBe("");
  });

  it("reads letters before a currency sign as that currency", () => {
    const parsed = parseStoryDraft(reply({ result: "I saved US$5." }), "5 people", []);
    if (!parsed.ok) throw new Error("unreadable");
    expect(parsed.value.result).toBe("");
    expect(kept([{ value: "US$5", label: "" }], "saved $5")).toEqual(["US$5"]);
  });

  it("lets only the same rank vouch for an ordinal, and never a count", () => {
    const ranked = (material: string, claim = "We ranked 1st of 40 teams.") => {
      const parsed = parseStoryDraft(reply({ result: claim }), material, []);
      if (!parsed.ok) throw new Error("unreadable");
      return parsed.value.result;
    };
    expect(ranked("1 year, 40 engineers")).toBe("");
    expect(ranked("ranked 1st of 40 teams")).toBe("We ranked 1st of 40 teams.");
    expect(ranked("came first of 40 teams")).toBe("We ranked 1st of 40 teams.");
    expect(ranked("a team of 3", "We came 3rd.")).toBe("");
    expect(ranked("came eleventh", "We came 11th.")).toBe("");
    // A rank is not a count, either way.
    expect(kept([{ value: "3", label: "awards" }], "3rd place")).toEqual([]);
    expect(kept([{ value: "3rd", label: "" }], "3 awards")).toEqual([]);
    expect(kept([{ value: "3rd", label: "" }], "3rd place")).toEqual(["3rd"]);
  });

  it("reads a date with a month name as the same date in any form", () => {
    const launched = (material: string, claim: string) => {
      const parsed = parseStoryDraft(reply({ action: claim }), material, []);
      if (!parsed.ok) throw new Error("unreadable");
      return parsed.value.action;
    };
    expect(launched("in 2024", "Launched in July 2024.")).toBe("");
    expect(launched("15 people in 2024", "Launched on 15 July 2024.")).toBe("");
    expect(launched("2024-07-15", "Launched in July 2024.")).toBe("Launched in July 2024.");
    expect(launched("Jul 2024", "Launched in 2024-07.")).toBe("Launched in 2024-07.");
    for (const form of ["15 July 2024", "July 15, 2024", "July 15th 2024", "15th Jul 2024", "Sept. 15, 2024"]) {
      const iso = form.startsWith("Sept") ? "2024-09-15" : "2024-07-15";
      expect(launched(form, `Launched on ${iso}.`)).toBe(`Launched on ${iso}.`);
      expect(launched(iso, `Launched on ${form}.`)).toBe(`Launched on ${form}.`);
    }
    expect(launched("July 2024", "Launched on July 15, 2024.")).toBe("");
    // A material date backs its bare year.
    expect(launched("July 2024", "Launched in 2024.")).toBe("Launched in 2024.");
    // A month with no year needs that month.
    expect(launched("in 2024", "Launched in July.")).toBe("");
    expect(launched("by July 2024", "Launched in July.")).toBe("Launched in July.");
    expect(launched("2024-07-01", "Launched in July.")).toBe("Launched in July.");
    // A month word used as a word is not a date.
    expect(launched("", "We may march on.")).toBe("We may march on.");
    const parsed = parseStoryDraft(reply({ action: "Launched on 15 July 2024." }), "", []);
    if (!parsed.ok) throw new Error("unreadable");
    expect(parsed.value.questions).toEqual(["What was the figure in: Launched on …?"]);
  });

  it("reads an unpadded date as a date", () => {
    const launched = (material: string, claim: string) => {
      const parsed = parseStoryDraft(reply({ action: claim }), material, []);
      if (!parsed.ok) throw new Error("unreadable");
      return parsed.value.action;
    };
    expect(launched("7 people, 15 sites, 2024", "Launched on 2024-7-15.")).toBe("");
    expect(launched("2024-07-15", "Launched on 2024-7-15.")).toBe("Launched on 2024-7-15.");
    expect(launched("2024-7-15", "Launched on 15 July 2024.")).toBe("Launched on 15 July 2024.");
    expect(kept([{ value: "7", label: "" }, { value: "15", label: "" }], "2024-7-15")).toEqual([]);
  });

  it("reads letters before a currency sign as another currency, except US", () => {
    for (const value of ["A$5", "C$5", "NZ$5"]) expect(kept([{ value, label: "" }], "saved $5")).toEqual([]);
    expect(kept([{ value: "$5", label: "" }], "saved A$5")).toEqual([]);
    expect(kept([{ value: "A$5", label: "" }], "saved A$5")).toEqual(["A$5"]);
    expect(kept([{ value: "$5", label: "" }], "saved US$5")).toEqual(["$5"]);
    expect(kept([{ value: "5", label: "" }], "saved A$5")).toEqual(["5"]);
  });
});

describe("a story in Career History", () => {
  it("names the story's state from its check and the current hash", () => {
    expect(storyState(null, "")).toBe("none");
    expect(storyState(story({ result: "" }), "h1")).toBe("draft");
    expect(storyState(story(), "h1")).toBe("unchecked");
    expect(storyState(story({ check: { hash: "h1", decision: "confirmed", at: "t" } }), "h1")).toBe("ready");
    expect(storyState(story({ check: { hash: "h0", decision: "confirmed", at: "t" } }), "h1")).toBe("unchecked");
    expect(storyState(story({ check: { hash: "h1", decision: "left-off", at: "t" } }), "h1")).toBe("left-off");
    // A story left off for an older version asks again.
    expect(storyState(story({ check: { hash: "h0", decision: "left-off", at: "t" } }), "h1")).toBe("unchecked");
    // A draft stays a draft whatever was answered before.
    expect(storyState(story({ action: " ", check: { hash: "h1", decision: "confirmed", at: "t" } }), "h1")).toBe("draft");
  });

  it("groups the sources pinned to one achievement by side, with changes not yet saved", () => {
    const items = [
      { id: "a", pin: { kind: "achievement", id: "x", statement: "", side: "problem" as const } },
      { id: "b", pin: { kind: "achievement", id: "x", statement: "" } },
      { id: "c", pin: { kind: "achievement", id: "y", statement: "", side: "problem" as const } },
      { id: "d", pin: { kind: "event", id: "x" } },
      { id: "e", pin: null },
    ];
    const groups = storySourceGroups(items, "x");
    expect(groups.problem.map((item) => item.id)).toEqual(["a"]);
    expect(groups.response.map((item) => item.id)).toEqual(["b"]);
    const moved = storySourceGroups(items, "x", { a: "response", b: "problem" });
    expect(moved.problem.map((item) => item.id)).toEqual(["b"]);
    expect(moved.response.map((item) => item.id)).toEqual(["a"]);
  });

  it("shares its length limits with the editor", () => {
    expect(STORY_LIMITS).toEqual({ part: 4000, numbers: 12, photos: 12, numberValue: 60, numberLabel: 120, caption: 300 });
  });
});

describe("matching a story request", () => {
  const roles = [
    {
      id: "r1",
      title: "Support lead",
      organization: "Acme",
      achievements: ["Cut returns by a third", "Fixed the cracking hinge on the lid"],
      achievementIds: ["a1", "a2"],
      achievementTitles: ["", "Fixed the cracking hinge"],
    },
  ];

  it("finds the achievement a story request is about", () => {
    const found = matchStoryRequest("help me turn the hinge fix into a story", roles);
    expect(found).toEqual([{ roleId: "r1", achievementId: "a2", label: "Fixed the cracking hinge \u00b7 Support lead at Acme" }]);
  });

  it("offers nothing when the message isn't about a story", () => {
    expect(matchStoryRequest("tell me about the hinge", roles)).toEqual([]);
    expect(matchStoryRequest("a story about nothing relevant", roles)).toEqual([]);
  });
});

describe("mentioning a story", () => {
  it("takes only the whole word", () => {
    expect(mentionsStory("show my history")).toBe(false);
    expect(mentionsStory("help with my stories")).toBe(true);
    expect(mentionsStory("storyboard")).toBe(false);
  });
});
