import { describe, expect, it } from "vitest";
import { planOrganizationRename } from "./organization-rename";

describe("planOrganizationRename", () => {
  const roles = [
    { id: "a", organization: "Penn Medicine" },
    { id: "b", organization: " penn  medicine" },
    { id: "c", organization: "Temple Health" },
  ];

  it("renames the organization on every role that names it", () => {
    expect(planOrganizationRename(roles, "penn medicine", "Penn Medicine Hospital")).toEqual({
      ok: true,
      changes: [
        { id: "a", organization: "Penn Medicine Hospital" },
        { id: "b", organization: "Penn Medicine Hospital" },
      ],
    });
  });

  it("merges into a name another organization already uses", () => {
    const plan = planOrganizationRename(roles, "Temple Health", "Penn Medicine");
    expect(plan).toEqual({ ok: true, changes: [{ id: "c", organization: "Penn Medicine" }] });
  });

  it("refuses an unknown organization, an empty name and the same name", () => {
    expect(planOrganizationRename(roles, "Drexel", "Drexel University")).toEqual({ ok: false, error: "not-found" });
    expect(planOrganizationRename(roles, "Temple Health", "  ")).toEqual({ ok: false, error: "name-required" });
    expect(planOrganizationRename([{ id: "c", organization: "Temple Health" }], "Temple Health", "Temple Health")).toEqual({
      ok: false,
      error: "same-name",
    });
  });
});
