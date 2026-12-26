import { describe, expect, it } from "vitest";
import { DEFAULT_ACTIVITY_CHOICES, FEED_HEIGHT, readActivityChoices } from "./activity-choices";

describe("readActivityChoices", () => {
  it("starts with nothing filtered, newest first, This week and Earlier folded", () => {
    expect(readActivityChoices(null)).toEqual(DEFAULT_ACTIVITY_CHOICES);
    expect(DEFAULT_ACTIVITY_CHOICES).toEqual({ searchOpen: false, query: "", kinds: [], job: "", order: "newest", folded: ["This week", "Earlier"], height: 340, open: "" });
  });

  it("keeps what is sound and drops the rest, field by field", () => {
    expect(
      readActivityChoices({ searchOpen: true, query: 7, kinds: ["note", "bogus", "note", "edit"], job: "r2", order: "sideways", folded: ["Today", "Someday"], height: 5000, open: 3 }),
    ).toEqual({ searchOpen: true, query: "", kinds: ["edit", "note"], job: "r2", order: "newest", folded: ["Today"], height: FEED_HEIGHT.max, open: "" });
    expect(readActivityChoices({ height: 20 }).height).toBe(FEED_HEIGHT.min);
    expect(readActivityChoices({ height: "tall" }).height).toBe(340);
    expect(readActivityChoices("nonsense")).toEqual(DEFAULT_ACTIVITY_CHOICES);
  });
});

describe("the open entry", () => {
  it("is kept by its key", () => {
    expect(readActivityChoices({ open: "r1:n1" }).open).toBe("r1:n1");
  });
});

describe("the folded days", () => {
  it("fall back to the default when none of the stored names is a day", () => {
    expect(readActivityChoices({ folded: ["Someday"] }).folded).toEqual(DEFAULT_ACTIVITY_CHOICES.folded);
    expect(readActivityChoices({ folded: "Today" }).folded).toEqual(DEFAULT_ACTIVITY_CHOICES.folded);
  });

  it("keep an explicit empty list, so every day can stay open", () => {
    expect(readActivityChoices({ folded: [] }).folded).toEqual([]);
  });

  it("keep the sound names from a mixed list", () => {
    expect(readActivityChoices({ folded: ["Someday", "Yesterday"] }).folded).toEqual(["Yesterday"]);
  });
});
