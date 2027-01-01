import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { draftRefusal, saveDraftRole } from "./draft-role";
import { stubBrowser, useRealApp } from "./test/app-fetch";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
});
afterEach(() => server.close());

const roles = async () =>
  ((await (await fetch("/api/work-map")).json()) as { roles: Array<{ id: string; title: string; description: string; endDate: string }> }).roles;
const draft = (extra: Record<string, unknown> = {}) => ({
  kind: "job" as const,
  title: "Charge Nurse",
  organization: "Mercy Hospital",
  startDate: "2020-05",
  endDate: "2021-02",
  isCurrent: false,
  description: "Nights on the cardiac floor",
  achievements: ["Precepted new grads"],
  ...extra,
});

describe("Saving a held copy from the duplicate review", () => {
  it("adds a new role with what the copy holds, in one request", async () => {
    const saved = await saveDraftRole(null, draft());
    expect(saved).toMatchObject({ ok: true });
    expect((await roles()).map((role) => [role.title, role.description, role.endDate])).toEqual([["Charge Nurse", "Nights on the cardiac floor", "2021-02"]]);
    expect(server.requests.filter((request) => request.path.startsWith("/api/work-map/roles")).map((request) => request.method)).toEqual(["POST"]);
  });

  it("makes no role when the server refuses the copy, however often it's tried, so there is nothing to clean up", async () => {
    for (let tries = 0; tries < 2; tries += 1) {
      expect(await saveDraftRole(null, draft({ endDate: "2020-04" }))).toEqual({ ok: false, error: "end-before-start" });
    }
    expect(await roles()).toEqual([]);
    expect(server.requests.some((request) => request.method === "DELETE")).toBe(false);
  });

  it("saves onto the role the copy came from, and keeps that role when the server refuses the change", async () => {
    const first = await saveDraftRole(null, draft());
    if (!first.ok) throw new Error("not saved");
    expect(await saveDraftRole(first.id, draft({ title: "Charge Nurse II" }))).toEqual({ ok: true, id: first.id });
    expect(await saveDraftRole(first.id, draft({ endDate: "2020-04" }))).toEqual({ ok: false, error: "end-before-start" });
    expect((await roles()).map((role) => [role.id, role.title])).toEqual([[first.id, "Charge Nurse II"]]);
  });

  it("says it couldn't save when the request fails", async () => {
    server.failWhen(() => true);
    expect(await saveDraftRole(null, draft())).toEqual({ ok: false, error: null });
  });
});

describe("What the review says when a copy isn't saved", () => {
  it("names dates out of order, and otherwise says it couldn't save", () => {
    expect(draftRefusal("end-before-start", "Could not save that role.")).toBe("The end can't be before the start. Change the dates, then save again.");
    expect(draftRefusal(null, "Could not save that role.")).toBe("Could not save that role.");
  });
});
