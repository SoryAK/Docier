import { describe, expect, it } from "vitest";
import { cleanStory, parseStoryDraft, prepareStory, storyHash, storyReady, storySide, type AchievementStory } from "./impact-story";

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
});
