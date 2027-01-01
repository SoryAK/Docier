import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { saveDraftRole } from "./draft-role";
import { stubBrowser, useRealApp } from "./test/app-fetch";

let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
});
afterEach(() => server.close());

const roles = async () => ((await (await fetch("/api/work-map")).json()) as { roles: Array<{ id: string; title: string; endDate: string }> }).roles;
const draft = (extra: Record<string, unknown> = {}) => ({
  kind: "job" as const,
  title: "Charge Nurse",
  organization: "Mercy Hospital",
  startDate: "2020-05",
  endDate: "2021-02",
  isCurrent: false,
  ...extra,
});

describe("Saving a held copy from the duplicate review", () => {
  it("adds a new role with what the copy holds", async () => {
    const saved = await saveDraftRole(null, draft());
    expect(saved).toMatchObject({ ok: true });
    expect((await roles()).map((role) => [role.title, role.endDate])).toEqual([["Charge Nurse", "2021-02"]]);
  });

  it("leaves no blank role behind when the server refuses the copy, however often it's tried", async () => {
    for (let tries = 0; tries < 2; tries += 1) {
      expect(await saveDraftRole(null, draft({ endDate: "2020-04" }))).toEqual({ ok: false, error: "end-before-start", madeRoleId: null });
    }
    expect(await roles()).toEqual([]);
  });

  it("keeps a role the copy came from when the server refuses the change", async () => {
    const first = await saveDraftRole(null, draft());
    if (!first.ok) throw new Error("not saved");
    expect(await saveDraftRole(first.id, draft({ endDate: "2020-04" }))).toEqual({ ok: false, error: "end-before-start", madeRoleId: null });
    expect((await roles()).map((role) => role.id)).toEqual([first.id]);
  });
});

describe("What the review says when a copy isn't saved", () => {
  it("names dates out of order, and otherwise says it couldn't save", async () => {
    const { draftRefusal } = await import("./draft-role");
    expect(draftRefusal("end-before-start", "Could not save that role.")).toBe("The end can't be before the start. Change the dates, then save again.");
    expect(draftRefusal(null, "Could not save that role.")).toBe("Could not save that role.");
  });
});

describe("Saving a held copy when the cleanup fails", () => {
  it("keeps the role it made when removing it fails, and the next try uses that role instead of making another", async () => {
    server.failWhen((method) => method === "DELETE");
    const refused = await saveDraftRole(null, draft({ endDate: "2020-04" }));
    expect(refused).toMatchObject({ ok: false, error: "end-before-start" });
    const made = refused.ok ? null : refused.madeRoleId;
    expect(made).toBeTruthy();
    expect((await roles()).map((role) => role.id)).toEqual([made]);
    server.failWhen(() => false);
    // Refused again, with the cleanup working now: the role it made goes.
    expect(await saveDraftRole(null, draft({ endDate: "2020-04" }), made)).toEqual({ ok: false, error: "end-before-start", madeRoleId: null });
    expect(await roles()).toEqual([]);
  });

  it("fills in the role a failed cleanup left, so a try that succeeds adds one role", async () => {
    server.failWhen((method) => method === "DELETE");
    const refused = await saveDraftRole(null, draft({ endDate: "2020-04" }));
    server.failWhen(() => false);
    const made = refused.ok ? null : refused.madeRoleId;
    const saved = await saveDraftRole(null, draft(), made);
    expect(saved).toEqual({ ok: true, id: made });
    expect((await roles()).map((role) => [role.id, role.title])).toEqual([[made, "Charge Nurse"]]);
  });

  it("makes a new role when the one a failed cleanup left is gone", async () => {
    server.failWhen((method) => method === "DELETE");
    const refused = await saveDraftRole(null, draft({ endDate: "2020-04" }));
    server.failWhen(() => false);
    const made = refused.ok ? null : refused.madeRoleId;
    await fetch(`/api/work-map/roles/${made}`, { method: "DELETE" });
    const saved = await saveDraftRole(null, draft(), made);
    expect(saved.ok).toBe(true);
    expect((await roles()).map((role) => role.title)).toEqual(["Charge Nurse"]);
  });
});
