import { describe, expect, it } from "vitest";
import { roleHistory, roleHistoryEntry } from "./role-history";
import type { WorkMapMoment, WorkMapRole } from "./work-map";

const moment = (id: string, date: string, title: string): WorkMapMoment => ({ id, date, title, detail: "", isPublic: true });

function role(over: Partial<WorkMapRole> & { milestones?: WorkMapMoment[]; events?: WorkMapMoment[]; notes?: WorkMapMoment[] } = {}): WorkMapRole {
  const { milestones = [], events = [], notes = [], ...rest } = over;
  return {
    id: "r1",
    kind: "job",
    title: "Mechatronics and Robotics Technician",
    organization: "Giants Direct",
    locationLabel: "",
    careerGroup: "",
    startDate: "2024-06-01",
    endDate: "",
    isCurrent: true,
    description: "",
    achievements: ["Kept the robots running"],
    factId: null,
    factVersion: null,
    evidenceIds: [],
    claims: [],
    locations: [],
    media: [],
    linkedEvidence: [],
    details: { milestones, events, notes } as unknown as WorkMapRole["details"],
    ...rest,
  };
}

const NOW = new Date(2026, 10, 23);

describe("roleHistory", () => {
  it("tells a current role year by year, newest first", () => {
    const years = roleHistory(
      role({
        milestones: [moment("m1", "2025-02", "Certified on the pick-and-place cell")],
        events: [moment("e1", "2025-11-03", "Peak season")],
        notes: [moment("n1", "2026-03", "Ask Maria for a reference")],
      }),
      { now: NOW },
    );
    expect(years.map((year) => [year.year, year.label])).toEqual([
      ["2026", "So far"],
      ["2025", "Year 2"],
      ["2024", "Started in June"],
    ]);
    expect(years[1]!.items.map((item) => [item.kind, item.month])).toEqual([
      ["event", "Nov"],
      ["milestone", "Feb"],
    ]);
    // An achievement with no date sits in the year the role started, with no month.
    expect(years[2]!.items.map((item) => [item.kind, item.month])).toEqual([["start", "Jun"], ["achievement", ""]]);
    expect(years[2]!.items.find((item) => item.kind === "start")?.text).toBe(
      "Started as Mechatronics and Robotics Technician",
    );
  });

  it("ends an ended role with the year it left, and no 'So far'", () => {
    const years = roleHistory(
      role({ startDate: "2022-03", endDate: "2023-09", isCurrent: false, achievements: [] }),
      { now: NOW },
    );
    expect(years.map((year) => year.label)).toEqual(["Left in September", "Started in March"]);
    expect(years[0]!.items).toMatchObject([{ kind: "end", text: "Left Giants Direct", month: "Sep" }]);
  });

  it("starts and ends in one year", () => {
    const years = roleHistory(role({ startDate: "2017-10", endDate: "2017-12", isCurrent: false, achievements: [] }), { now: NOW });
    expect(years).toHaveLength(1);
    expect(years[0]!.label).toBe("Started in October");
    expect(years[0]!.items.map((item) => item.kind)).toEqual(["end", "start"]);
  });

  it("filters by kind and searches the text", () => {
    const r = role({
      milestones: [moment("m1", "2025-02", "Certified")],
      notes: [moment("n1", "2026-03", "Ask Maria for a reference"), moment("n2", "2025-05", "Met Dan")],
    });
    const notes = roleHistory(r, { filter: "note", now: NOW });
    expect(notes.flatMap((year) => year.items.map((item) => item.text))).toEqual(["Ask Maria for a reference", "Met Dan"]);
    // Start and end only show under All.
    expect(roleHistory(r, { filter: "achievement", now: NOW }).flatMap((y) => y.items.map((i) => i.kind))).toEqual(["achievement"]);
    expect(roleHistory(r, { query: "MARIA", now: NOW }).flatMap((y) => y.items.map((i) => i.id))).toEqual(["n1"]);
    expect(roleHistory(r, { query: "nothing like this", now: NOW })).toEqual([]);
  });

  it("can run oldest first", () => {
    const years = roleHistory(role({ notes: [moment("n1", "2026-03", "A"), moment("n2", "2026-08", "B")] }), {
      order: "oldest",
      now: NOW,
    });
    expect(years.map((year) => year.year)).toEqual(["2024", "2026"]);
    expect(years[1]!.items.map((item) => item.id)).toEqual(["n1", "n2"]);
  });

  it("leaves out what has no usable date, and gives nothing for a role with no start", () => {
    const years = roleHistory(role({ notes: [moment("n1", "someday", "Undated"), moment("n2", "", "Blank")] }), { now: NOW });
    expect(years.flatMap((year) => year.items.map((item) => item.id))).not.toContain("n1");
    expect(roleHistory(role({ startDate: "", notes: [moment("n3", "2025-01", "Still shows")] }), { now: NOW })
      .flatMap((year) => year.items.map((item) => item.id))).toEqual(["n3"]);
    expect(roleHistory(role({ startDate: "", achievements: [] }), { now: NOW })).toEqual([]);
  });

  it("shows each person from when you started working together, or from the role's start", () => {
    const people = [
      { linkId: "p1", contactId: "c1", name: "Maria Reyes", role: "", organization: "", email: "", photoUrl: null, note: "trained me", since: "" },
      { linkId: "p2", contactId: "c2", name: "Dan Kim", role: "", organization: "", email: "", photoUrl: null, note: "", since: "2025-05" },
    ];
    const years = roleHistory({ ...role({ achievements: [] }), people }, { now: NOW });
    expect(years.flatMap((year) => year.items.filter((item) => item.kind === "person").map((item) => [year.year, item.text, item.month]))).toEqual([
      ["2025", "Started working with Dan Kim", "May"],
      ["2024", "Started working with Maria Reyes · trained me", "Jun"],
    ]);
    expect(roleHistory({ ...role(), people }, { filter: "person", now: NOW }).flatMap((y) => y.items.map((i) => i.id))).toEqual(["p2", "p1"]);
  });

  it("words a confirmation by who confirmed it", () => {
    const base = { contactId: "c", role: "", organization: "", email: "", photoUrl: null, note: "", since: "" };
    const at = "2026-11-20T10:00:00.000Z";
    const people = [
      { ...base, linkId: "a", name: "Maria", confirmation: { requestId: "q", status: "approved" as const, note: "", answeredAt: at, answeredFrom: "browser" as const, direction: "sent" as const } },
      { ...base, linkId: "b", name: "Dan", confirmation: { requestId: "q2", status: "approved" as const, note: "", answeredAt: at, answeredFrom: "docier" as const, direction: "sent" as const } },
      { ...base, linkId: "c", name: "Sam", confirmation: { requestId: "", status: "approved" as const, note: "", answeredAt: at, answeredFrom: "docier" as const, direction: "received" as const } },
    ];
    const texts = roleHistory({ ...role({ achievements: [] }), people }, { filter: "person", now: NOW })[0]!.items.map((item) => item.text);
    expect(texts).toEqual(expect.arrayContaining(["Maria confirmed you worked together", "Dan confirmed you worked together, both ways", "You confirmed working with Sam"]));
  });

  it("puts a dated achievement in its own year and month", () => {
    const years = roleHistory(
      { ...role({ achievements: ["Cut downtime", "Trained two technicians"] }), achievementIds: ["a1", "a2"], achievementDates: ["2025-04", ""] },
      { filter: "achievement", now: NOW },
    );
    expect(years.map((year) => [year.year, year.items.map((item) => [item.id, item.month])])).toEqual([
      ["2025", [["a1", "Apr"]]],
      ["2024", [["a2", ""]]],
    ]);
  });

  it("shows an achievement by its short title when it has one", () => {
    const years = roleHistory(
      { ...role({ achievements: ["Cut robot downtime across the line", "Trained two"] }), achievementIds: ["a1", "a2"], achievementTitles: ["Less downtime", ""] },
      { filter: "achievement", now: NOW },
    );
    expect(years[0]!.items.map((item) => item.text)).toEqual(["Less downtime", "Trained two"]);
  });

  it("accepts a year alone as a date", () => {
    const years = roleHistory(role({ startDate: "2019", achievements: [], isCurrent: false, endDate: "" }), { now: NOW });
    expect(years).toEqual([{ year: "2019", label: "Started", items: [expect.objectContaining({ kind: "start", month: "" })] }]);
  });
  it("shows changes under All, in the year they were made, newest first", () => {
    const edits = [
      { id: "e2", at: "2026-11-20T15:00:00.000Z", area: "role" as const, summary: "Changed the title to Lead", canUndo: true, blocked: null },
      { id: "e1", at: "2025-03-02T09:00:00.000Z", area: "details" as const, summary: "Changed pay", canUndo: false, blocked: "changed-since" as const },
    ];
    const years = roleHistory(role({ edits }), { now: NOW });
    const changes = years.flatMap((year) => year.items.filter((item) => item.kind === "edit").map((item) => [year.year, item.text]));
    expect(changes).toEqual([["2026", "Changed the title to Lead"], ["2025", "Changed pay"]]);
    expect(years[0]!.label).toBe("So far");
    expect(roleHistory(role({ edits }), { filter: "note", now: NOW })).toEqual([]);
    expect(roleHistory(role({ edits }), { filter: "edit", now: NOW }).flatMap((year) => year.items).map((item) => item.id)).toEqual(["e2", "e1"]);
  });

  it("leaves a change that only added a note out of All, where the note itself shows", () => {
    const edits = [{ id: "e3", at: "2026-11-20T15:00:00.000Z", area: "details" as const, summary: "Added a note: Nights", canUndo: true, blocked: null, keys: ["notes"] }];
    const notes = [moment("n1", "2026-11-20", "Nights")];
    const all = roleHistory(role({ edits, notes }), { now: NOW }).flatMap((year) => year.items.map((item) => item.id));
    expect(all).toContain("n1");
    expect(all).not.toContain("e3");
    expect(roleHistory(role({ edits, notes }), { filter: "edit", now: NOW }).flatMap((year) => year.items.map((item) => item.id))).toEqual(["e3"]);
  });
});

describe("roleHistoryEntry", () => {
  it("finds an entry the years show", () => {
    const item = roleHistoryEntry(role({ milestones: [moment("m1", "2025-03", "Night lead")] }), "m1");
    expect(item).toMatchObject({ id: "m1", kind: "milestone", text: "Night lead", date: "2025-03", month: "Mar" });
  });

  it("finds a milestone, event, or note with no date, which the years leave out", () => {
    const undated = role({ milestones: [moment("m0", "", "Trained hires")], events: [moment("e0", "", "Fire drill")], notes: [moment("n0", "soon", "Ask about days")] });
    expect(roleHistory(undated).flatMap((year) => year.items).some((item) => item.id === "m0")).toBe(false);
    expect(roleHistoryEntry(undated, "m0")).toMatchObject({ id: "m0", kind: "milestone", text: "Trained hires", date: "", month: "" });
    expect(roleHistoryEntry(undated, "e0")).toMatchObject({ kind: "event", text: "Fire drill", date: "" });
    expect(roleHistoryEntry(undated, "n0")).toMatchObject({ kind: "note", text: "Ask about days", date: "" });
    expect(roleHistoryEntry(undated, "missing")).toBeNull();
  });
});
