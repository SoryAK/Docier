import { describe, expect, it } from "vitest";
import { activityWhen, careerActivity, isNewActivity } from "./career-activity";
import type { WorkMapMoment, WorkMapRole } from "./work-map";

const moment = (id: string, date: string, title: string): WorkMapMoment => ({ id, date, title, detail: "", isPublic: false });

function role(over: Partial<WorkMapRole> & { notes?: WorkMapMoment[]; milestones?: WorkMapMoment[]; summary?: string } = {}): WorkMapRole {
  const { notes = [], milestones = [], summary = "", ...rest } = over;
  return {
    id: "r1",
    kind: "job",
    title: "Technician",
    organization: "Sharp Packaging",
    locationLabel: "",
    careerGroup: "",
    startDate: "2023-01-01",
    endDate: "",
    isCurrent: true,
    description: "",
    achievements: [],
    factId: null,
    factVersion: null,
    evidenceIds: [],
    claims: [],
    locations: [],
    media: [],
    linkedEvidence: [],
    details: { notes, milestones, events: [], summary } as unknown as WorkMapRole["details"],
    ...rest,
  };
}

// Wednesday, December 16, 2026, at noon.
const NOW = new Date(2026, 11, 16, 12);
const at = (day: number, hour = 10) => new Date(2026, 11, day, hour).toISOString();

describe("careerActivity", () => {
  const sharp = role({
    summary: "Night shift team lead",
    notes: [moment("n1", "2026-12-15", "Asked about days")],
    milestones: [moment("m1", "2025-03", "Moved to night lead")],
    edits: [{ id: "e1", at: at(16), area: "role", summary: "Changed the group", canUndo: true, blocked: null }],
  });
  const waters = role({
    id: "r2",
    organization: "Waters Corp.",
    isCurrent: false,
    endDate: "2022-06",
    startDate: "2021-01",
    edits: [{ id: "e2", at: at(12), area: "role", summary: "Changed the title to Tech", canUndo: true, blocked: null }],
  });

  it("puts what's live first, then each record under the day it happened, newest first", () => {
    const days = careerActivity([sharp, waters], { now: NOW });
    expect(days.map((day) => [day.day, day.items.map((item) => item.text)])).toEqual([
      ["Now", ["Night shift team lead"]],
      ["Today", ["Changed the group"]],
      ["Yesterday", ["Asked about days"]],
      ["This week", ["Changed the title to Tech"]],
      ["Earlier", ["Moved to night lead"]],
    ]);
    expect(days[1]!.items[0]).toMatchObject({ roleId: "r1", organization: "Sharp Packaging", kind: "edit", id: "e1" });
    expect(days[4]!.items[0]!.stamp).toBe("Mar 2025");
  });

  it("leaves out starts, endings and people, which the job's own page tells", () => {
    const days = careerActivity([waters], { now: NOW });
    expect(days.flatMap((day) => day.items).map((item) => item.kind)).toEqual(["edit"]);
  });

  it("shows the kinds picked, together, without what's live", () => {
    expect(careerActivity([sharp, waters], { kinds: ["edit"], now: NOW }).flatMap((day) => day.items.map((item) => item.id))).toEqual(["e1", "e2"]);
    expect(careerActivity([sharp], { kinds: ["note"], now: NOW }).map((day) => day.day)).toEqual(["Yesterday"]);
    expect(careerActivity([sharp], { kinds: ["edit", "note"], now: NOW }).flatMap((day) => day.items.map((item) => item.id))).toEqual(["e1", "n1"]);
  });

  it("lists under Changes a change that only touched notes, milestones, events or achievements", () => {
    const noted = role({ edits: [{ id: "e3", at: at(16), area: "details", summary: "Removed a note", canUndo: true, blocked: null, keys: ["notes"] }] });
    expect(careerActivity([noted], { kinds: ["edit"], now: NOW }).flatMap((day) => day.items.map((item) => item.id))).toEqual(["e3"]);
    // Picked with notes it still shows, since Changes was asked for.
    expect(careerActivity([noted], { kinds: ["edit", "note"], now: NOW }).flatMap((day) => day.items.map((item) => item.id))).toContain("e3");
    // Recent still leaves it out: the note itself is already there.
    expect(careerActivity([noted], { now: NOW }).flatMap((day) => day.items.map((item) => item.id))).not.toContain("e3");
  });

  it("narrows to one job, and searches the text and the job's name", () => {
    expect(careerActivity([sharp, waters], { roleId: "r2", now: NOW }).flatMap((day) => day.items.map((item) => item.id))).toEqual(["e2"]);
    expect(careerActivity([sharp, waters], { query: "waters", now: NOW }).flatMap((day) => day.items.map((item) => item.id))).toEqual(["e2"]);
  });

  it("names a current job's title as what's live when it has no summary", () => {
    const days = careerActivity([role()], { now: NOW });
    expect(days[0]).toMatchObject({ day: "Now", items: [{ kind: "now", text: "Technician" }] });
  });

  it("puts a job's next shift under Now, after the job, and opens nothing else", () => {
    const shifts = [
      { id: "s1", role_id: "r1", day: "2026-12-17", start: "19:00", end: "07:00", name: "Night", note: "", series_id: null, role_title: "Technician", organization: "Sharp Packaging", role_current: true, series_size: 1 },
    ];
    const now = careerActivity([sharp, waters], { now: NOW, shifts })[0]!;
    expect(now.items.map((item) => [item.kind, item.label, item.text])).toEqual([
      ["now", "Now", "Night shift team lead"],
      ["shift", "Next shift", "Night, tomorrow 19:00–07:00 · in 31 h"],
    ]);
    const twelve = careerActivity([sharp], { now: NOW, shifts, timeFormat: "12h" })[0]!;
    expect(twelve.items[1]!.text).toBe("Night, tomorrow 7 PM–7 AM · in 31 h");
    expect(careerActivity([sharp], { now: NOW, shifts, kinds: ["note"] }).some((day) => day.day === "Now")).toBe(false);
  });

  it("counts an event as a milestone", () => {
    const withEvent = role({ details: { notes: [], milestones: [], events: [{ id: "v1", date: "2026-12-14", title: "Plant tour", detail: "", isPublic: false }], summary: "" } as unknown as WorkMapRole["details"] });
    expect(careerActivity([withEvent], { kinds: ["milestone"], now: NOW }).flatMap((day) => day.items.map((item) => item.id))).toEqual(["v1"]);
  });

  it("reads oldest first: days and entries turn around", () => {
    const days = careerActivity([sharp, waters], { now: NOW, order: "oldest" });
    expect(days.map((day) => day.day)).toEqual(["Earlier", "This week", "Yesterday", "Today", "Now"]);
    expect(days[0]!.items.map((item) => item.id)).toEqual(["m1"]);
  });

  it("says when each entry happened, and carries a change's fields", () => {
    const changed = role({ edits: [{ id: "e9", at: at(16, 9), area: "role", summary: "Changed the title", canUndo: true, blocked: null, changes: [{ label: "Title", was: "Tech", now: "Lead" }] }] });
    const item = careerActivity([changed], { now: NOW, kinds: ["edit"] })[0]!.items[0]!;
    expect(item.when).toBe("3 h");
    expect(item.at).toBe(at(16, 9));
    expect(item.changes).toEqual([{ label: "Title", was: "Tech", now: "Lead" }]);
  });
});

describe("activityWhen", () => {
  it("reads minutes, hours, yesterday, days, then the month", () => {
    expect(activityWhen(new Date(2026, 11, 16, 12).toISOString(), NOW)).toBe("now");
    expect(activityWhen(new Date(2026, 11, 16, 11, 55).toISOString(), NOW)).toBe("5 min");
    expect(activityWhen(new Date(2026, 11, 16, 9).toISOString(), NOW)).toBe("3 h");
    expect(activityWhen(new Date(2026, 11, 15, 9).toISOString(), NOW)).toBe("yesterday");
    expect(activityWhen("2026-12-12", NOW)).toBe("4 d");
    expect(activityWhen("2025-03", NOW)).toBe("Mar 2025");
    expect(activityWhen("", NOW)).toBe("");
  });
});

describe("isNewActivity", () => {
  const item = { id: "x", roleId: "r", organization: "o", kind: "edit" as const, text: "t", stamp: "", at: at(16), when: "" };
  it("is new only when recorded after the last visit", () => {
    expect(isNewActivity(item, null)).toBe(false);
    expect(isNewActivity(item, at(15))).toBe(true);
    expect(isNewActivity(item, at(16, 11))).toBe(false);
    expect(isNewActivity({ ...item, kind: "now" }, at(1))).toBe(false);
  });

  it("goes by when a change was saved, never by the date a note or milestone is about", () => {
    // A milestone dated ahead would otherwise stay new after everything is marked seen,
    // and a note dated last month, added today, would never be new.
    expect(isNewActivity({ ...item, kind: "milestone", at: "2027-03-01" }, at(16, 11))).toBe(false);
    expect(isNewActivity({ ...item, kind: "note", at: "2026-12-16" }, at(15))).toBe(false);
  });
});
