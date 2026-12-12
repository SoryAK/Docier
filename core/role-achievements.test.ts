import { describe, expect, it } from "vitest";
import {
  achievementIdsForLines,
  achievementStatement,
  editRoleAchievements,
  readAchievementEdit,
  prepareAchievementDate,
  prepareAchievementLinks,
  prepareAchievementTitle,
  readRoleAchievements,
  reconcileRoleAchievements,
  roleAchievementStatements,
} from "./role-achievements";

describe("role achievements", () => {
  it("keeps an id when the line is edited", () => {
    const previous = [
      { id: "a", statement: "Kept the line." },
      { id: "b", statement: "Tuned the belt." },
    ];
    expect(
      reconcileRoleAchievements(previous, ["Kept the line.", "Tuned the night belt."], () => "new"),
    ).toEqual([
      { id: "a", statement: "Kept the line." },
      { id: "b", statement: "Tuned the night belt." },
    ]);
  });

  it("keeps ids when lines are reordered and mints one for a new line", () => {
    const previous = [
      { id: "a", statement: "First" },
      { id: "b", statement: "Second" },
    ];
    expect(reconcileRoleAchievements(previous, ["Second", "Added", "First"], () => "c")).toEqual([
      { id: "b", statement: "Second" },
      { id: "c", statement: "Added" },
      { id: "a", statement: "First" },
    ]);
  });

  it("drops the id of a removed line", () => {
    expect(
      reconcileRoleAchievements(
        [
          { id: "a", statement: "Stay" },
          { id: "b", statement: "Go" },
        ],
        ["Stay"],
        () => "new",
      ),
    ).toEqual([{ id: "a", statement: "Stay" }]);
  });

  it("reads legacy strings and stored records", () => {
    let n = 0;
    const legacy = readRoleAchievements(["  Kept the line. ", ""], () => `id-${(n += 1)}`);
    expect(legacy).toEqual({
      items: [{ id: "id-1", statement: "Kept the line." }],
      changed: true,
    });
    const stored = readRoleAchievements(
      [{ id: "a", statement: "Kept the line." }],
      () => "unused",
    );
    expect(stored).toEqual({
      items: [{ id: "a", statement: "Kept the line." }],
      changed: false,
    });
    expect(roleAchievementStatements(JSON.stringify(["Kept the line.", { id: "b", statement: "Second" }]))).toEqual([
      "Kept the line.",
      "Second",
    ]);
  });

  it("returns the current statement for an achievement id", () => {
    expect(achievementStatement(["Old", "Current"], ["a", "b"], "b")).toBe("Current");
    expect(achievementStatement(["Old"], ["a"], "missing")).toBeNull();
  });

  it("keeps an achievement's month through reading, rewording, and reordering", () => {
    const stored = JSON.stringify([
      { id: "a", statement: "Cut downtime", date: "2025-04" },
      { id: "b", statement: "Trained two technicians", date: "2025-13" },
      { id: "c", statement: "Rebuilt the conveyor", date: "  " },
    ]);
    const read = readRoleAchievements(stored, () => "new");
    expect(read.items).toEqual([
      { id: "a", statement: "Cut downtime", date: "2025-04" },
      { id: "b", statement: "Trained two technicians" },
      { id: "c", statement: "Rebuilt the conveyor" },
    ]);
    // A bad month is dropped on read, and that counts as a change to save.
    expect(read.changed).toBe(true);
    const next = reconcileRoleAchievements(read.items, ["Rebuilt the conveyor", "Cut robot downtime by a third"], () => "new");
    expect(next).toEqual([
      { id: "c", statement: "Rebuilt the conveyor" },
      { id: "a", statement: "Cut robot downtime by a third", date: "2025-04" },
    ]);
  });

  it("reads a month for an achievement, or clears it", () => {
    expect(prepareAchievementDate("2025-04")).toEqual({ ok: true, value: "2025-04" });
    expect(prepareAchievementDate("2025-04-17")).toEqual({ ok: true, value: "2025-04" });
    expect(prepareAchievementDate("")).toEqual({ ok: true, value: "" });
    expect(prepareAchievementDate(null)).toEqual({ ok: true, value: "" });
    expect(prepareAchievementDate("April")).toEqual({ ok: false, error: "date-invalid" });
    expect(prepareAchievementDate("2025-00")).toEqual({ ok: false, error: "date-invalid" });
  });

  it("keeps an achievement's links through reading and rewording, dropping what isn't a link", () => {
    const stored = JSON.stringify([
      {
        id: "a",
        statement: "Cut downtime",
        links: { people: ["p1", 7], moments: ["m1"], places: ["s1"], skills: [" PLC troubleshooting ", "plc troubleshooting", ""] },
      },
    ]);
    const read = readRoleAchievements(stored, () => "new");
    expect(read.items[0]).toEqual({
      id: "a",
      statement: "Cut downtime",
      links: { people: ["p1"], moments: ["m1"], places: ["s1"], skills: ["PLC troubleshooting"] },
    });
    const next = reconcileRoleAchievements(read.items, ["Cut downtime by a third"], () => "new");
    expect(next[0]!.links).toEqual({ people: ["p1"], moments: ["m1"], places: ["s1"], skills: ["PLC troubleshooting"] });
  });

  it("reads links for an achievement", () => {
    expect(prepareAchievementLinks({ people: ["p1", "p1"], skills: ["Swisslog robotics", " swisslog robotics "] })).toEqual({
      ok: true,
      value: { people: ["p1"], moments: [], places: [], skills: ["Swisslog robotics"] },
    });
    expect(prepareAchievementLinks({ skills: ["x".repeat(61)] })).toEqual({ ok: false, error: "links-invalid" });
    expect(prepareAchievementLinks({ people: "p1" })).toEqual({ ok: false, error: "links-invalid" });
    expect(prepareAchievementLinks(null)).toEqual({ ok: false, error: "links-invalid" });
  });

  it("keeps a short title on an achievement through reading and rewording", () => {
    const read = readRoleAchievements(JSON.stringify([{ id: "a", statement: "Cut downtime across the line", title: "  Cut downtime  " }]), () => "new");
    expect(read.items[0]).toEqual({ id: "a", statement: "Cut downtime across the line", title: "Cut downtime" });
    expect(reconcileRoleAchievements(read.items, ["Cut downtime across both lines"], () => "new")[0]).toEqual({
      id: "a",
      statement: "Cut downtime across both lines",
      title: "Cut downtime",
    });
    expect(prepareAchievementTitle("  Cut downtime ")).toEqual({ ok: true, value: "Cut downtime" });
    expect(prepareAchievementTitle("")).toEqual({ ok: true, value: "" });
    expect(prepareAchievementTitle("x".repeat(81))).toEqual({ ok: false, error: "title-too-long" });
  });
});

describe("stories on achievements", () => {
  const story = { problem: "Doors jammed", action: "Swapped the hinge", result: "No more jams", numbers: [], photos: [], alsoOn: [], featured: false, check: null };

  it("keeps a stored story when reading achievements", () => {
    const read = readRoleAchievements(JSON.stringify([{ id: "a", statement: "Fixed the hinge", story }]), () => "new");
    expect(read.items[0]!.story).toEqual(story);
    expect(read.changed).toBe(false);
  });

  it("keeps a story with its own line through a reconcile", () => {
    const previous = [
      { id: "a", statement: "Fixed the hinge", story },
      { id: "b", statement: "Trained techs" },
    ];
    const result = reconcileRoleAchievements(previous, ["Trained techs", "Fixed the hinge"], () => "new");
    expect(result.map((item) => item.id)).toEqual(["b", "a"]);
    expect(result[1]!.story).toEqual(story);
    expect(result[0]!.story).toBeUndefined();
  });

  it("never hands a story to another line by position", () => {
    const previous = [{ id: "a", statement: "Fixed the hinge", story }];
    const result = reconcileRoleAchievements(previous, ["Cut stops by 30%"], () => "new");
    expect(result).toEqual([
      { id: "new", statement: "Cut stops by 30%" },
      { id: "a", statement: "Fixed the hinge", story: { ...story, unmatched: true } },
    ]);
  });

  it("still reuses a leftover without a story by position", () => {
    const previous = [{ id: "a", statement: "Fixed the hinge" }];
    expect(reconcileRoleAchievements(previous, ["Fixed the hinges"], () => "new")).toEqual([{ id: "a", statement: "Fixed the hinges" }]);
  });
});

describe("the owner's own edits to achievements", () => {
  const story = { problem: "Doors jammed", action: "Swapped the hinge", result: "No more jams", numbers: [], photos: [], alsoOn: [], featured: false, check: null };
  const hinge = { id: "a", statement: "Fixed the hinge", title: "Hinge", date: "2024-03", links: { people: ["p1"], moments: [], places: [], skills: [] }, story };

  it("keeps the id, story and other fields when a line is reworded", () => {
    const result = editRoleAchievements([hinge], [{ id: "a", statement: "Fixed the hinges on line 2" }], () => "new");
    expect(result).toEqual([{ ...hinge, statement: "Fixed the hinges on line 2" }]);
  });

  it("deletes a line the owner leaves out, story included", () => {
    const other = { id: "b", statement: "Trained techs" };
    expect(editRoleAchievements([hinge, other], [{ id: "b", statement: "Trained techs" }], () => "new")).toEqual([other]);
    expect(editRoleAchievements([hinge], [], () => "new")).toEqual([]);
  });

  it("gives a new line its own id, never a removed line's story", () => {
    expect(editRoleAchievements([hinge], [{ statement: "Cut stops by 30%" }], () => "new")).toEqual([{ id: "new", statement: "Cut stops by 30%" }]);
  });

  it("keeps a line marked new from taking a removed line's title or month", () => {
    const plain = { id: "b", statement: "Trained techs", title: "Training", date: "2023-01" };
    expect(editRoleAchievements([plain], [{ id: "", statement: "Cut stops by 30%" }], () => "new")).toEqual([{ id: "new", statement: "Cut stops by 30%" }]);
  });

  it("keeps an achievement on one line, so a job edit sent as plain text keeps its story", () => {
    const twoLines = editRoleAchievements([hinge], [{ id: "a", statement: "Fixed the hinge\non line 2" }], () => "new");
    expect(twoLines[0]!.statement).toBe("Fixed the hinge on line 2");
    expect(readAchievementEdit(["Cut returns\r\n  by a third"], ["a"])).toEqual([{ id: "a", statement: "Cut returns by a third" }]);
    const stored = readRoleAchievements(JSON.stringify([{ ...hinge, statement: "Fixed the hinge\non line 2" }]), () => "new");
    expect(stored.items[0]!.statement).toBe("Fixed the hinge on line 2");
    expect(stored.items[0]!.story).toBeDefined();
  });

  it("matches by wording when no id is sent, and ignores an id it doesn't know", () => {
    const result = editRoleAchievements([hinge], [{ id: "gone", statement: "Fixed the hinge" }], () => "new");
    expect(result).toEqual([hinge]);
  });

  it("clears the import flag once the owner rewords the line", () => {
    const flagged = { ...hinge, story: { ...story, unmatched: true } };
    expect(editRoleAchievements([flagged], [{ id: "a", statement: "Fixed the hinge" }], () => "new")[0]!.story?.unmatched).toBe(true);
    expect(editRoleAchievements([flagged], [{ id: "a", statement: "Fixed both hinges" }], () => "new")[0]!.story?.unmatched).toBeUndefined();
  });

  it("reads the lines and ids sent to change a role", () => {
    expect(readAchievementEdit([" One ", "", "Two"], ["a", "x", ""])).toEqual([{ id: "a", statement: "One" }, { id: "", statement: "Two" }]);
    expect(readAchievementEdit(["One"], undefined)).toEqual([{ statement: "One" }]);
    // An empty list with no ids leaves the lines alone; with ids it removes them all.
    expect(readAchievementEdit([], undefined)).toBeNull();
    expect(readAchievementEdit([], [])).toEqual([]);
    expect(readAchievementEdit(undefined, ["a"])).toBeNull();
  });
});

describe("ids for lines edited as text", () => {
  const role = { achievements: ["Fixed the hinge", "Trained techs", "Cut stops"], achievementIds: ["a", "b", "c"] };

  it("keeps ids for unchanged and moved lines", () => {
    expect(achievementIdsForLines(role, ["Cut stops", "Fixed the hinge", "Trained techs"])).toEqual(["c", "a", "b"]);
  });

  it("takes a line changed in place as the same line reworded", () => {
    expect(achievementIdsForLines(role, ["Fixed the hinges on line 2", "Trained techs", "Cut stops"])).toEqual(["a", "b", "c"]);
  });

  it("takes a removed line as removed, and an added one as new", () => {
    expect(achievementIdsForLines(role, ["Fixed the hinge", "Cut stops"])).toEqual(["a", "c"]);
    expect(achievementIdsForLines(role, ["Fixed the hinge", "Trained techs", "New one", "Cut stops"])).toEqual(["a", "b", "", "c"]);
  });

  it("doesn't guess when lines were both removed and changed in one place", () => {
    expect(achievementIdsForLines(role, ["Something else", "Cut stops"])).toEqual(["", "c"]);
  });

  it("gives blank lines no id", () => {
    expect(achievementIdsForLines(role, ["Fixed the hinge", "  ", "Trained techs", "Cut stops"])).toEqual(["a", "", "b", "c"]);
  });
});
