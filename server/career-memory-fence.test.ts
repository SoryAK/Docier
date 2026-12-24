import { describe, expect, it } from "vitest";
import { readCareerMemory } from "./career-memory";
import { openDatabase } from "./db";
import { ensureOccupant } from "./occupant";
import {
  createWorkMapRole,
  readWorkMap,
  removeWorkMapRole,
  renameOrganization,
  updateWorkMapRole,
} from "./work-map";

async function career(organizations: string[]) {
  const db = openDatabase(":memory:");
  const occupantId = ensureOccupant(db).id;
  for (const organization of organizations) {
    await createWorkMapRole(db, occupantId, { kind: "job", title: "Tech", organization, locationLabel: "Remote" });
  }
  return { db, occupantId, roles: readWorkMap(db, occupantId).roles };
}

function factsFor(db: ReturnType<typeof openDatabase>, occupantId: string, roleId: string) {
  return readCareerMemory(db, occupantId).facts.filter((fact) => fact.subjectId === roleId);
}

describe("a role's fact sync after the role is removed", () => {
  it("writes no fact for a role removed while its edit's facts were on their way", async () => {
    const { db, occupantId, roles } = await career(["Acme"]);
    const role = roles[0]!;
    const saving = updateWorkMapRole(db, occupantId, role.id, { title: "Lead tech" });
    removeWorkMapRole(db, occupantId, role.id, "");
    await saving.catch(() => undefined);
    expect(factsFor(db, occupantId, role.id)).toEqual([]);
    db.close();
  });

  it("skips a removed role in a rename across several roles, and still syncs the others", async () => {
    const { db, occupantId, roles } = await career(["Acme", "Acme"]);
    const [first, second] = roles as [typeof roles[0], typeof roles[0]];
    const renaming = renameOrganization(db, occupantId, "Acme", "Acme Co");
    removeWorkMapRole(db, occupantId, first.id, "");
    await renaming;
    expect(factsFor(db, occupantId, first.id)).toEqual([]);
    const kept = factsFor(db, occupantId, second.id).find(
      (fact) => fact.factType === "role" && fact.status === "canonical",
    );
    expect((kept?.value as { organization?: string }).organization).toBe("Acme Co");
    db.close();
  });

  it("finishes a rename when a later role is removed before its facts are read", async () => {
    const { db, occupantId, roles } = await career(["Acme", "Acme"]);
    const [, second] = roles as [typeof roles[0], typeof roles[0]];
    const renaming = renameOrganization(db, occupantId, "Acme", "Acme Co");
    removeWorkMapRole(db, occupantId, second.id, "");
    await expect(renaming).resolves.toBeDefined();
    expect(factsFor(db, occupantId, second.id)).toEqual([]);
    db.close();
  });
});

describe("two overlapping edits of one role", () => {
  it("leaves the role's canonical fact at the newer edit", async () => {
    const { db, occupantId, roles } = await career(["Acme"]);
    const role = roles[0]!;
    const first = updateWorkMapRole(db, occupantId, role.id, { title: "Lead tech" });
    const second = updateWorkMapRole(db, occupantId, role.id, { title: "Head tech" });
    await Promise.all([first, second]);
    expect(readWorkMap(db, occupantId).roles.find((item) => item.id === role.id)?.title).toBe("Head tech");
    const canonical = factsFor(db, occupantId, role.id).find(
      (fact) => fact.factType === "role" && fact.status === "canonical",
    );
    expect((canonical?.value as { title?: string }).title).toBe("Head tech");
    db.close();
  });
});
