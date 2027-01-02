import { moveColleaguesToNetwork, readRolePeople } from "./role-people";
import { forgetRoleDocumentLinks, readRoleDocuments } from "./role-documents";
import { forgetToolRoleLinks, listTools } from "./personal-tools";
import { careerPageTools, publishesProfilePhoto } from "../core/career-page";
import { isIsoDate } from "../core/home-next-steps";
import { endBeforeStart, isOrderableDate } from "../core/month-input";
import { prepareClientLocationId } from "../core/work-map";
import { prepareRoleLinks, type RoleLinkKind } from "../core/role-links";
import { prepareRoleGlance } from "../core/role-glance";
import { careerGroupKey, planGroupRename, prepareCareerGroup, renamedHiddenGroups, renameReliesOnHiddenGroup } from "../core/career-groups";
import { planOrganizationRename } from "../core/organization-rename";
import {
  logRoleEvent,
  markUndone,
  clearConfirmationIfNotCurrent,
  readRoleEdits,
  readRoleFields,
  readStoredEdit,
  recordDetailsEdit,
  recordFieldsEdit,
  removeRoleEdits,
  type StoredEdit,
} from "./role-edits";
import { prepareShiftTypes, prepareWorkSetup, type RoleShift, type WorkSetupError } from "../core/role-work-setup";
import { undoBlock, type RoleEditBlock, type RoleFields } from "../core/role-edits";
import { applyRateChange, isDayDate, payHistoryFits, preparePayAndBenefits, type PayError, type PayFrequency } from "../core/role-pay";
import type { PayJob } from "../core/pay-jobs";
import { legacyFrequency, type PayScheduleKind } from "../core/pay-schedule";
import { equipmentFromNames, prepareGear, type EquipmentItem, type GearError } from "../core/role-gear";
import { prepareReflection, type ReflectionError } from "../core/role-reflection";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  EMPTY_WORK_MAP_DETAILS,
  LINKED_EVIDENCE_KINDS,
  PROFILE_AVATAR_MAX_BYTES,
  avatarExtension,
  isAvatarType,
  isLinkedEvidenceUrl,
  linkedEvidenceFromPage,
  normalizeWorkMapDetails,
  workMapColleagues,
  workMapOverviewFields,
  workMapLink,
  attachFactsToWorkMapRole,
  buildWorkMapSnapshot,
  normalizeSlug,
  planLinkedEvidenceFacts,
  planWorkMapPublicationSettings,
  publicationFingerprintSettings,
  planWorkMapRoleFactSync,
  prepareLinkedEvidence,
  prepareLinkedEvidenceDelete,
  prepareWorkMapLocation,
  readLinkedPage,
  type LinkedEvidence,
  type PreparedLinkedEvidence,
  prepareWorkMapRoleCreate,
  prepareWorkMapRoleDraft,
  prepareWorkMapRoleDelete,
  readCanvasBoards,
  prepareAchievementDate,
  prepareAchievementLinks,
  prepareAchievementTitle,
  liveAchievementLinks,
  type AchievementLinks,
  readRoleAchievements,
  reconcileRoleAchievements,
  resolveAchievementPin,
  nominatimAddressLine,
  presentWorkMapPlace,
  type WorkMapLocation,
  type WorkMapMedia,
  type WorkMapMoment,
  type WorkMapPlace,
  type WorkMapPublicationSettings,
  type WorkMapRole,
  type WorkMapRoleDetails,
  type WorkMapShare,
  type WorkMapSnapshot,
} from "../core/index";
import {
  mintOccupantApproval,
  persistApprovedChange,
  persistAuditEvent,
} from "./change-sets";
import {
  backfillCareerMemory,
  commitOccupantFactOperations,
  readCareerMemory,
  saveEvidence,
} from "./career-memory";
import type { CanvasBoard } from "../core/canvas-board";
import {
  applyCanvasSave,
  readCanvasWrite,
} from "../core/canvas-actions";
import { loadCareerFile } from "./history";
import { readProfile } from "./occupant";
import type { FetchedPage, PageFetch } from "./page-capture";
import { uploadPath } from "./upload-path";

type JsonObject = Record<string, unknown>;

export function readWorkMap(db: DatabaseSync, occupantId: string) {
  backfillCareerMemory(db, occupantId);
  moveColleaguesToNetwork(db, occupantId);
  const career = loadCareerFile(db, occupantId);
  const facts = readCareerMemory(db, occupantId).facts;
  const records = db
    .prepare(
      `SELECT id, kind, title, company, location, start_date, end_date,
              is_current, description, achievements_json, career_group, current_confirmed_at,
              dates_revision
       FROM work_history WHERE occupant_id = ? ORDER BY created_at, rowid`,
    )
    .all(occupantId) as JsonObject[];
  const roles = records.map((row) =>
    attachFactsToWorkMapRole(mapRole(db, occupantId, row), facts),
  );
  return {
    profile: readProfile(db, occupantId),
    roles,
    skills: career.skills,
    settings: readWorkMapSettings(db, occupantId),
    stats: {
      roles: roles.filter((role) => role.kind === "job").length,
      education: roles.filter((role) => role.kind === "school").length,
      mapped: roles.filter((role) => role.locations.length > 0).length,
      publicMedia: roles.flatMap((role) => role.media).filter((item) => item.isPublic)
        .length,
    },
    studyBoards: readStudyBoards(db, occupantId),
    studyRevision: readStudyRevision(db, occupantId),
  };
}

export async function updateWorkMapRole(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
) {
  requireRole(db, occupantId, roleId);
  backfillCareerMemory(db, occupantId);
  const beforeFields = readRoleFields(db, occupantId, roleId)!;
  const existing = db
    .prepare(
      `SELECT kind, title, company, location, start_date, end_date, is_current,
              description, achievements_json, career_group
       FROM work_history WHERE id = ? AND occupant_id = ?`,
    )
    .get(roleId, occupantId) as JsonObject;
  const careerGroup = "careerGroup" in input ? prepareCareerGroup(input.careerGroup) : { ok: true as const, value: String(existing.career_group ?? "") };
  if (!careerGroup.ok) throw new WorkMapStoreError(careerGroup.error);
  const achievementLines = stringArray(input.achievements);
  const previousAchievements = readRoleAchievements(
    existing.achievements_json,
    randomUUID,
  ).items;
  const achievements = achievementLines.length
    ? reconcileRoleAchievements(previousAchievements, achievementLines, randomUUID)
    : previousAchievements;
  const nextKind = "kind" in input
    ? prepareWorkMapRoleCreate({ kind: input.kind })
    : {
        ok: true as const,
        value: {
          kind:
            existing.kind === "school" || existing.kind === "internship"
              ? existing.kind
              : "job",
        },
      };
  if (!nextKind.ok) throw new WorkMapStoreError(nextKind.error);
  // Dates are checked against what is stored now, not what the sender last saw. Only a change to
  // either date is checked, so a role whose dates were already out of order can still be edited.
  const nextStart = text(input.startDate) || String(existing.start_date);
  const nextEnd = "endDate" in input ? text(input.endDate) : String(existing.end_date);
  const datesChanged = nextStart !== String(existing.start_date) || nextEnd !== String(existing.end_date);
  // Dates written some other way, like "March 2019" from an import, can't be put in order, so they pass.
  if (
    datesChanged &&
    isOrderableDate(nextStart) &&
    isOrderableDate(nextEnd) &&
    endBeforeStart(nextStart, nextEnd)
  ) {
    throw new WorkMapStoreError("end-before-start");
  }
  db.prepare(
    `UPDATE work_history SET kind = ?, title = ?, company = ?, location = ?,
       start_date = ?, end_date = ?, is_current = ?, description = ?,
       achievements_json = ?, career_group = ? WHERE id = ? AND occupant_id = ?`,
  ).run(
    nextKind.value.kind,
    text(input.title) || String(existing.title),
    text(input.organization) || String(existing.company),
    text(input.locationLabel) || String(existing.location),
    nextStart,
    nextEnd,
    typeof input.isCurrent === "boolean"
      ? Number(input.isCurrent)
      : Number(existing.is_current),
    "description" in input ? text(input.description) : String(existing.description),
    achievementLines.length
      ? JSON.stringify(achievements)
      : String(existing.achievements_json),
    careerGroup.value,
    roleId,
    occupantId,
  );
  clearConfirmationIfNotCurrent(db, occupantId, roleId);
  recordFieldsEdit(db, occupantId, roleId, beforeFields, readRoleFields(db, occupantId, roleId)!);
  await syncRoleFacts(db, occupantId, roleId);
  return readWorkMap(db, occupantId).roles.find((item) => item.id === roleId);
}

/** Renames a group on every role in it, in one go. Refuses with the plan's error code. */
export async function renameCareerGroup(db: DatabaseSync, occupantId: string, from: unknown, to: unknown) {
  const roles = readWorkMap(db, occupantId).roles;
  const plan = planGroupRename(roles, text(from), typeof to === "string" ? to : "");
  if (!plan.ok) throw new WorkMapStoreError(plan.error);
  let changes = plan.changes.map((change) => ({ id: change.id, value: change.careerGroup }));
  // A group kept off the published page stays off it under its new name. The page's
  // settings change first, against the revision read here, so a failure leaves the
  // group as it was; and if the roles then fail to save, the key it added comes off again.
  const settings = readWorkMapSettings(db, occupantId);
  const hidden = renamedHiddenGroups(settings.hiddenGroups ?? [], text(from), plan.changes[0]!.careerGroup);
  const revision = readWorkMapSettingsUpdatedAt(db, occupantId);
  if (hidden) await saveWorkMapSettings(db, occupantId, { ...settings, hiddenGroups: hidden, updatedAt: revision } as unknown as JsonObject);
  try {
    // Another rename may have saved while the settings waited: plan again on the roles as they
    // are now, with nothing awaited before the roles save, so two groups never merge.
    if (hidden) {
      const fresh = planGroupRename(readWorkMap(db, occupantId).roles, text(from), typeof to === "string" ? to : "");
      if (!fresh.ok) throw new WorkMapStoreError(fresh.error);
      changes = fresh.changes.map((change) => ({ id: change.id, value: change.careerGroup }));
    }
    // When the new name is already hidden, these roles stay off the page only because of that
    // key. Moving the settings' revision with the roles makes a failed rename that is still
    // taking that key back find its revision stale, so it leaves the key in place.
    const relies = !hidden && renameReliesOnHiddenGroup(settings.hiddenGroups ?? [], text(from), plan.changes[0]!.careerGroup);
    commitRoleColumn(db, occupantId, "career_group", changes, relies ? () => bumpWorkMapSettingsRevision(db, occupantId) : undefined);
  } catch (error) {
    // Take back only the key this rename added, from the list as it is now, so a change
    // saved meanwhile stays. If that can't save, the extra key only keeps more off the page.
    if (hidden) {
      const added = careerGroupKey(plan.changes[0]!.careerGroup);
      const now = readWorkMapSettings(db, occupantId);
      await saveWorkMapSettings(db, occupantId, {
        ...now,
        hiddenGroups: (now.hiddenGroups ?? []).filter((key) => key !== added),
        updatedAt: readWorkMapSettingsUpdatedAt(db, occupantId),
      } as unknown as JsonObject).catch(() => undefined);
    }
    throw error;
  }
  await syncRolesFacts(db, occupantId, changes);
  return readWorkMap(db, occupantId).roles;
}

/** Renames an organization on every role that names it, in one go. */
export async function renameOrganization(db: DatabaseSync, occupantId: string, from: unknown, to: unknown) {
  const roles = readWorkMap(db, occupantId).roles;
  const plan = planOrganizationRename(roles, text(from), typeof to === "string" ? to : "");
  if (!plan.ok) throw new WorkMapStoreError(plan.error);
  const changes = plan.changes.map((change) => ({ id: change.id, value: change.organization }));
  commitRoleColumn(db, occupantId, "company", changes);
  await syncRolesFacts(db, occupantId, changes);
  return readWorkMap(db, occupantId).roles;
}

/** Sets one column on several roles in a single transaction, recording each role's edit. */
function commitRoleColumn(
  db: DatabaseSync,
  occupantId: string,
  column: "career_group" | "company",
  changes: Array<{ id: string; value: string }>,
  alongside?: () => void,
) {
  db.exec("BEGIN");
  try {
    for (const change of changes) {
      const before = readRoleFields(db, occupantId, change.id)!;
      db.prepare(`UPDATE work_history SET ${column} = ? WHERE id = ? AND occupant_id = ?`).run(change.value, change.id, occupantId);
      recordFieldsEdit(db, occupantId, change.id, before, readRoleFields(db, occupantId, change.id)!);
    }
    alongside?.();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/**
 * Brings each changed role's facts in step, once its change is saved. Returns the
 * roles skipped because they were removed (or their facts changed) on the way.
 */
async function syncRolesFacts(db: DatabaseSync, occupantId: string, changes: Array<{ id: string }>) {
  const skipped: string[] = [];
  for (const change of changes) {
    if (!(await syncRoleFacts(db, occupantId, change.id))) skipped.push(change.id);
  }
  return skipped;
}

/** Remembers (date) or forgets (null) that the occupant said the role is still current. */
export function confirmRoleCurrent(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  date: string | null,
  /** The dates revision the answer was given about; a different one means the role changed since. */
  seenRevision?: number,
) {
  requireRole(db, occupantId, roleId);
  if (date !== null) {
    if (!isIsoDate(date)) throw new WorkMapStoreError("date-invalid");
    const row = db
      .prepare("SELECT is_current, end_date, dates_revision FROM work_history WHERE id = ? AND occupant_id = ?")
      .get(roleId, occupantId) as JsonObject;
    if (seenRevision !== undefined && Number(row.dates_revision) !== seenRevision) {
      throw new WorkMapStoreError("role-changed");
    }
    if (Number(row.is_current) !== 1 || String(row.end_date ?? "").trim() !== "") {
      throw new WorkMapStoreError("role-not-current");
    }
  }
  db.prepare("UPDATE work_history SET current_confirmed_at = ? WHERE id = ? AND occupant_id = ?").run(
    date,
    roleId,
    occupantId,
  );
  return readWorkMap(db, occupantId).roles.find((item) => item.id === roleId);
}

/**
 * Records the role as it now stands as evidence, and brings its facts in step.
 * False if the role was removed first, or before its facts could be written.
 * If another sync of the same role changed its facts first, the role is read
 * and planned again (a few times), so the newer edit's facts still land.
 */
async function syncRoleFacts(db: DatabaseSync, occupantId: string, roleId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = await syncRoleFactsOnce(db, occupantId, roleId);
    if (result !== "facts-changed") return result;
  }
  return false;
}

async function syncRoleFactsOnce(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
): Promise<boolean | "facts-changed"> {
  const updated = db
    .prepare(
      `SELECT id, kind, title, company, location, start_date, end_date,
              is_current, description, achievements_json, career_group
       FROM work_history WHERE id = ? AND occupant_id = ?`,
    )
    .get(roleId, occupantId) as JsonObject | undefined;
  if (!updated) return false;
  const role = mapRole(db, occupantId, updated);
  const evidence = saveEvidence(db, occupantId, {
    sourceType: "work-map",
    sourceRef: `work-map:${roleId}:${randomUUID()}`,
    title: `Work Map edit: ${role.title}`,
    content: {
      roleId,
      kind: role.kind,
      title: role.title,
      organization: role.organization,
      locationLabel: role.locationLabel,
      startDate: role.startDate,
      endDate: role.endDate,
      isCurrent: role.isCurrent,
      description: role.description,
      achievements: role.achievements,
    },
  });
  const facts = readCareerMemory(db, occupantId).facts;
  const written = await commitOccupantFactOperations(
    db,
    occupantId,
    `Sync Work Map role: ${role.title}`,
    planWorkMapRoleFactSync({
      role,
      facts,
      evidenceId: evidence.id,
    }),
    { roleId, facts },
  );
  if (!written.skipped) return true;
  // Skipped: a removed role stays without facts; a role still here lost only
  // to a sync that changed its facts first, so it is tried again.
  const stillThere = db
    .prepare("SELECT 1 FROM work_history WHERE id = ? AND occupant_id = ?")
    .get(roleId, occupantId);
  return stillThere ? "facts-changed" : false;
}

/**
 * Undoes one change to a role's own fields or details: puts back what it
 * replaced, if nothing has changed the same thing since. The undo is recorded
 * as a change too, so it can be undone in turn.
 */
export async function undoRoleEdit(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  editId: string,
): Promise<{ ok: true } | { ok: false; error: "edit-missing" | RoleEditBlock }> {
  requireRole(db, occupantId, roleId);
  const edit = readStoredEdit(db, occupantId, roleId, editId);
  if (!edit) return { ok: false, error: "edit-missing" };
  const fields = readRoleFields(db, occupantId, roleId)!;
  const details = readDetails(db, occupantId, roleId);
  const blocked = undoBlock(edit, edit.area === "role" ? fields : details);
  if (blocked) return { ok: false, error: blocked };
  if (edit.area === "role") {
    const next = { ...fields, ...edit.before } as RoleFields;
    db.prepare(
      `UPDATE work_history SET kind = ?, title = ?, company = ?, location = ?,
         start_date = ?, end_date = ?, is_current = ?, description = ?,
         degree = ?, field = ?, achievements_json = ?, career_group = ? WHERE id = ? AND occupant_id = ?`,
    ).run(
      next.kind,
      next.title,
      next.organization,
      next.locationLabel,
      next.startDate,
      next.endDate,
      Number(next.isCurrent),
      next.description,
      next.degree,
      next.field,
      JSON.stringify(next.achievements),
      next.careerGroup ?? "",
      roleId,
      occupantId,
    );
    // An undo that ends the role drops its still-current confirmation; one that leaves it current keeps it.
    clearConfirmationIfNotCurrent(db, occupantId, roleId);
    recordFieldsEdit(db, occupantId, roleId, fields, next, { of: edit });
    await syncRoleFacts(db, occupantId, roleId);
  } else {
    const restored = { ...details, ...edit.before } as WorkMapRoleDetails;
    // A link to a schedule removed since is not brought back: deleted links read as none everywhere.
    // A schedule still linked says how often the job is paid, as it has since that edit.
    const link = restored.compensation?.payScheduleId;
    const kind = link ? payScheduleKind(db, occupantId, link) : null;
    const kept =
      link && !kind
        ? { ...restored, compensation: { ...restored.compensation, payScheduleId: null } }
        : kind
          ? { ...restored, compensation: { ...restored.compensation, frequency: legacyFrequency(kind as PayScheduleKind) } }
          : restored;
    writeDetails(db, occupantId, roleId, kept, { of: edit });
  }
  markUndone(db, occupantId, edit);
  return { ok: true };
}

export async function createWorkMapRole(
  db: DatabaseSync,
  occupantId: string,
  input: JsonObject,
) {
  const prepared = prepareWorkMapRoleDraft(input);
  if (!prepared.ok) throw new WorkMapStoreError(prepared.error);
  // The same order check a change gets; dates written some other way, like "March 2019", can't be put in order, so they pass.
  const { startDate, endDate } = prepared.value;
  if (isOrderableDate(startDate) && isOrderableDate(endDate) && endBeforeStart(startDate, endDate)) {
    throw new WorkMapStoreError("end-before-start");
  }
  backfillCareerMemory(db, occupantId);
  const id = randomUUID();
  const now = new Date().toISOString();
  const achievements = reconcileRoleAchievements([], prepared.value.achievements, randomUUID);
  db.prepare(
    `INSERT INTO work_history
      (id, occupant_id, kind, title, company, location, start_date, end_date,
       is_current, description, achievements_json, degree, field, career_group, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    occupantId,
    prepared.value.kind,
    prepared.value.title,
    prepared.value.organization,
    prepared.value.locationLabel,
    prepared.value.startDate,
    prepared.value.endDate,
    Number(prepared.value.isCurrent),
    prepared.value.description,
    JSON.stringify(achievements),
    "",
    "",
    prepared.value.careerGroup,
    now,
  );
  const created = db
    .prepare(
      `SELECT id, kind, title, company, location, start_date, end_date,
              is_current, description, achievements_json, career_group
       FROM work_history WHERE id = ? AND occupant_id = ?`,
    )
    .get(id, occupantId) as JsonObject;
  const role = mapRole(db, occupantId, created);
  const evidence = saveEvidence(db, occupantId, {
    sourceType: "work-map",
    sourceRef: `work-map:${id}:${randomUUID()}`,
    title: `Work Map create: ${prepared.value.title || prepared.value.organization || prepared.value.kind}`,
    content: {
      roleId: id,
      kind: prepared.value.kind,
    },
  });
  const facts = readCareerMemory(db, occupantId).facts;
  await commitOccupantFactOperations(
    db,
    occupantId,
    `Create Work Map role: ${prepared.value.kind}`,
    planWorkMapRoleFactSync({
      role,
      facts,
      evidenceId: evidence.id,
    }),
  );
  return readWorkMap(db, occupantId).roles.find((item) => item.id === id);
}

export function saveWorkMapDetails(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
): WorkMapRoleDetails {
  requireRole(db, occupantId, roleId);
  const current = readDetails(db, occupantId, roleId);
  const details: WorkMapRoleDetails = {
    techStack: arrayOrCurrent(input.techStack, current.techStack),
    milestones: momentsOrCurrent(input.milestones, current.milestones),
    events: momentsOrCurrent(input.events, current.events),
    notes: momentsOrCurrent(input.notes, current.notes),
    // Merged into what's saved, so this older form keeps the newer pay fields.
    compensation: isObject(input.compensation)
      ? {
          ...current.compensation,
          currency: text(input.compensation.currency) || current.compensation.currency,
          period:
            input.compensation.period === "hourly" ? "hourly" : "annual",
          amount:
            typeof input.compensation.amount === "number"
              ? input.compensation.amount
              : current.compensation.amount,
          visibility:
            input.compensation.visibility === "public" ||
            input.compensation.visibility === "range"
              ? input.compensation.visibility
              : "private",
        }
      : current.compensation,
    payHistory: current.payHistory,
    benefitNotes: current.benefitNotes,
    timeOff: current.timeOff,
    ratings: current.ratings,
    leaving: current.leaving,
    commute: current.commute,
    uniformItems: current.uniformItems,
    glance: current.glance,
    // Names typed here become items; items already saved keep their details.
    equipmentItems: Array.isArray(input.equipment)
      ? syncEquipmentItems(current.equipmentItems, stringArray(input.equipment))
      : current.equipmentItems,
    // Merged into what's saved, so a form that only knows some fields keeps the rest.
    schedule: isObject(input.schedule)
      ? {
          ...current.schedule,
          ...("shift" in input.schedule ? { shift: text(input.schedule.shift) } : {}),
          ...("hoursPerWeek" in input.schedule
            ? {
                hoursPerWeek:
                  typeof input.schedule.hoursPerWeek === "number"
                    ? input.schedule.hoursPerWeek
                    : null,
              }
            : {}),
          ...("workMode" in input.schedule
            ? {
                workMode:
                  input.schedule.workMode === "remote" ||
                  input.schedule.workMode === "hybrid"
                    ? input.schedule.workMode
                    : "onsite",
              }
            : {}),
        }
      : current.schedule,
    shifts: current.shifts,
    team: current.team,
    skillsGained: current.skillsGained,
    promotions: current.promotions,
    benefits: arrayOrCurrent(input.benefits, current.benefits),
    paidTimeOff:
      "paidTimeOff" in input ? text(input.paidTimeOff) : current.paidTimeOff,
    environment:
      "environment" in input ? text(input.environment) : current.environment,
    growth: "growth" in input ? text(input.growth) : current.growth,
    departure: "departure" in input ? text(input.departure) : current.departure,
    workplaceRating:
      typeof input.workplaceRating === "number"
        ? Math.max(1, Math.min(5, input.workplaceRating))
        : current.workplaceRating,
    uniform: "uniform" in input ? text(input.uniform) : current.uniform,
    equipment: arrayOrCurrent(input.equipment, current.equipment),
    skills: arrayOrCurrent(input.skills, current.skills),
    share: shareOrCurrent(input.share, current.share),
    summary: "summary" in input ? text(input.summary) : current.summary,
    website: linkOrCurrent(input.website, current.website, "website" in input),
    linkedin: linkOrCurrent(input.linkedin, current.linkedin, "linkedin" in input),
    instagram: linkOrCurrent(input.instagram, current.instagram, "instagram" in input),
    facebook: linkOrCurrent(input.facebook, current.facebook, "facebook" in input),
    x: linkOrCurrent(input.x, current.x, "x" in input),
    youtube: linkOrCurrent(input.youtube, current.youtube, "youtube" in input),
    colleagues:
      "colleagues" in input
        ? workMapColleagues(input.colleagues)
        : current.colleagues,
    overviewFields:
      "overviewFields" in input
        ? workMapOverviewFields(input.overviewFields)
        : current.overviewFields,
  };
  writeDetails(db, occupantId, roleId, details);
  return details;
}

/** Saves a role's whole work setup: schedule, shifts, team, and growth. */
export function saveWorkSetup(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
): { ok: true; details: WorkMapRoleDetails } | { ok: false; error: WorkSetupError } {
  requireRole(db, occupantId, roleId);
  const current = readDetails(db, occupantId, roleId);
  const prepared = prepareWorkSetup(input, randomUUID, current.shifts);
  if (!prepared.ok) return prepared;
  const { share, ...setup } = prepared.value;
  const details: WorkMapRoleDetails = {
    ...current,
    ...setup,
    share: { ...current.share, ...share },
  };
  writeDetails(db, occupantId, roleId, details);
  return { ok: true, details };
}

/** Saves a job's named shifts, its shift types, and nothing else of its work setup. */
export function saveShiftTypes(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
): { ok: true; shifts: RoleShift[] } | { ok: false; error: WorkSetupError } {
  requireRole(db, occupantId, roleId);
  const current = readDetails(db, occupantId, roleId);
  const prepared = prepareShiftTypes(input.shifts, randomUUID, current.shifts);
  if (!prepared.ok) return prepared;
  writeDetails(db, occupantId, roleId, { ...current, shifts: prepared.value });
  return { ok: true, shifts: prepared.value };
}

/** How a pay schedule pays, or undefined once it was removed. */
function payScheduleKind(db: DatabaseSync, occupantId: string, id: string): string | undefined {
  return (db.prepare("SELECT kind FROM pay_schedules WHERE id = ? AND occupant_id = ?").get(id, occupantId) as { kind: string } | undefined)?.kind;
}

function payScheduleExists(db: DatabaseSync, occupantId: string, id: string): boolean {
  return Boolean(db.prepare("SELECT id FROM pay_schedules WHERE id = ? AND occupant_id = ?").get(id, occupantId));
}

/** Today as the occupant's local day, YYYY-MM-DD. */
function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}


/**
 * Saves a role's pay and benefits. Whether pay is published is left as it was.
 * A changed rate is logged in the pay history: from `rateDay` (today by default), or, with
 * `rateFrom: "earlier"`, for earlier paydays too. A pay schedule named must exist.
 */
export function savePayAndBenefits(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
): { ok: true; details: WorkMapRoleDetails } | { ok: false; error: PayError | "pay-schedule-not-found" } {
  requireRole(db, occupantId, roleId);
  const current = readDetails(db, occupantId, roleId);
  const prepared = preparePayAndBenefits(input, current.compensation, randomUUID);
  if (!prepared.ok) return prepared;
  const scheduleId = prepared.value.compensation.payScheduleId;
  if (scheduleId && !payScheduleExists(db, occupantId, scheduleId)) {
    // A link to a removed schedule (brought back by undo) is sent back as it was: it means none.
    if (scheduleId !== current.compensation.payScheduleId) return { ok: false, error: "pay-schedule-not-found" };
    prepared.value.compensation.payScheduleId = null;
  } else if (scheduleId) {
    // How often the job is paid comes from its schedule, so the two never disagree.
    const frequency = legacyFrequency(payScheduleKind(db, occupantId, scheduleId) as PayScheduleKind);
    prepared.value.compensation.frequency = frequency;
  }
  const rateDay = input.rateDay === undefined ? localToday() : input.rateDay;
  if (typeof rateDay !== "string" || !isDayDate(rateDay)) return { ok: false, error: "pay-event-date-invalid" };
  const rateFrom = input.rateFrom === "earlier" ? "earlier" : "now";
  const role = db.prepare("SELECT start_date FROM work_history WHERE id = ? AND occupant_id = ?").get(roleId, occupantId) as { start_date: string };
  // A start known only by its year has no day to date the starting rate: it gets none, rather than an invented one.
  const monthStart = role.start_date.length === 7 ? `${role.start_date}-01` : role.start_date.slice(0, 10);
  const startDay = isDayDate(monthStart) ? monthStart : "";
  const saved = { compensation: current.compensation, payHistory: current.payHistory } as Parameters<typeof applyRateChange>[1];
  const value = applyRateChange(prepared.value, saved, rateFrom, rateDay, startDay, randomUUID);
  // The next save reads only so many changes: refuse one that would lose the newest.
  if (!payHistoryFits(value)) return { ok: false, error: "pay-history-full" };
  const details: WorkMapRoleDetails = { ...current, ...value };
  writeDetails(db, occupantId, roleId, details);
  return { ok: true, details };
}

/** Every job's pay, for pay schedules: Schedule's paydays and a job's estimate. */
export function listPayJobs(db: DatabaseSync, occupantId: string): PayJob[] {
  const rows = db
    .prepare(
      `SELECT id, title, company, start_date, end_date, is_current FROM work_history
       WHERE occupant_id = ? AND kind IN ('job', 'internship') ORDER BY start_date DESC, created_at DESC`,
    )
    .all(occupantId) as { id: string; title: string; company: string; start_date: string; end_date: string; is_current: number }[];
  return rows.map((row) => {
    const details = readDetails(db, occupantId, row.id);
    return {
      id: row.id,
      title: row.title,
      organization: row.company,
      current: row.is_current === 1,
      startDate: row.start_date,
      endDate: row.is_current === 1 ? "" : row.end_date,
      pay: { ...details.compensation, payScheduleId: details.compensation.payScheduleId && payScheduleExists(db, occupantId, details.compensation.payScheduleId) ? details.compensation.payScheduleId : null },
      payHistory: details.payHistory,
    };
  });
}

/** Sets how often a schedule's jobs are paid after the schedule changed. Every N days has none, so its jobs show none. */
export function followPaySchedule(db: DatabaseSync, occupantId: string, scheduleId: string, frequency: PayFrequency | ""): void {
  const jobs = db.prepare("SELECT id FROM work_history WHERE occupant_id = ? AND kind IN ('job', 'internship')").all(occupantId) as { id: string }[];
  for (const job of jobs) {
    const current = readDetails(db, occupantId, job.id);
    if (current.compensation.payScheduleId !== scheduleId || current.compensation.frequency === frequency) continue;
    writeDetails(db, occupantId, job.id, { ...current, compensation: { ...current.compensation, frequency } });
  }
}

/** Clears a removed pay schedule from its jobs, which keep `frequency` (when there is one). Returns their ids. */
export function clearPaySchedule(db: DatabaseSync, occupantId: string, scheduleId: string, frequency: PayFrequency | ""): string[] {
  const cleared: string[] = [];
  const jobs = db.prepare("SELECT id FROM work_history WHERE occupant_id = ? AND kind IN ('job', 'internship')").all(occupantId) as { id: string }[];
  for (const job of jobs) {
    const current = readDetails(db, occupantId, job.id);
    if (current.compensation.payScheduleId !== scheduleId) continue;
    const compensation = { ...current.compensation, payScheduleId: null, frequency: frequency || current.compensation.frequency };
    writeDetails(db, occupantId, job.id, { ...current, compensation });
    cleared.push(job.id);
  }
  return cleared;
}

/** Saves a role's details, and records what changed. */
function writeDetails(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  details: WorkMapRoleDetails,
  undo?: { of: StoredEdit },
) {
  const before = readDetails(db, occupantId, roleId);
  db.prepare(
    `INSERT INTO work_history_details
      (work_history_id, occupant_id, details_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(work_history_id) DO UPDATE SET
       details_json = excluded.details_json,
       updated_at = excluded.updated_at`,
  ).run(roleId, occupantId, JSON.stringify(details), new Date().toISOString());
  recordDetailsEdit(db, occupantId, roleId, before, readDetails(db, occupantId, roleId), undo);
}

/** Older forms send equipment as names: keep matching items, add the rest. */
function syncEquipmentItems(items: EquipmentItem[], names: string[]): EquipmentItem[] {
  const fresh = equipmentFromNames(
    names.filter((name) => !items.some((item) => item.name.toLowerCase() === name.toLowerCase())),
    randomUUID,
  );
  return [...items.filter((item) => names.some((name) => name.toLowerCase() === item.name.toLowerCase())), ...fresh];
}

/** Saves a role's equipment and uniform. */
export function saveGear(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
): { ok: true; details: WorkMapRoleDetails } | { ok: false; error: GearError } {
  requireRole(db, occupantId, roleId);
  const prepared = prepareGear(input, randomUUID);
  if (!prepared.ok) return prepared;
  const current = readDetails(db, occupantId, roleId);
  const { share, ...gear } = prepared.value;
  const details: WorkMapRoleDetails = { ...current, ...gear, share: { ...current.share, ...share } };
  writeDetails(db, occupantId, roleId, details);
  return { ok: true, details };
}

/** Saves the company's links on a role: its website and social accounts. */
export function saveRoleLinks(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
): { ok: true; details: WorkMapRoleDetails } | { ok: false; error: "url-invalid"; field: RoleLinkKind } {
  requireRole(db, occupantId, roleId);
  const prepared = prepareRoleLinks(input);
  if (!prepared.ok) return prepared;
  const details: WorkMapRoleDetails = { ...readDetails(db, occupantId, roleId), ...prepared.value };
  writeDetails(db, occupantId, roleId, details);
  return { ok: true, details };
}

/** Saves what shows in the line under a role's name by choice: for now, its pay. */
export function saveRoleGlance(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
): { ok: true; details: WorkMapRoleDetails } | { ok: false; error: "glance-invalid" } {
  requireRole(db, occupantId, roleId);
  const prepared = prepareRoleGlance(input);
  if (!prepared.ok) return prepared;
  const details: WorkMapRoleDetails = { ...readDetails(db, occupantId, roleId), ...prepared.value };
  writeDetails(db, occupantId, roleId, details);
  return { ok: true, details };
}

/** Saves how a role looks in hindsight: ratings, leaving, commute, environment. */
export function saveReflection(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
): { ok: true; details: WorkMapRoleDetails } | { ok: false; error: ReflectionError } {
  requireRole(db, occupantId, roleId);
  const prepared = prepareReflection(input);
  if (!prepared.ok) return prepared;
  const current = readDetails(db, occupantId, roleId);
  const { share, ...reflection } = prepared.value;
  const details: WorkMapRoleDetails = { ...current, ...reflection, share: { ...current.share, ...share } };
  writeDetails(db, occupantId, roleId, details);
  return { ok: true, details };
}

/**
 * Adds a place to a role. A client may name the new place's id, so a retried save adds it once:
 * the same id on the same role gives back the place already added (`added` false), and an id
 * that belongs to anything else is refused.
 */
export function addWorkMapLocation(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
): { location: WorkMapLocation; added: boolean } {
  requireRole(db, occupantId, roleId);
  const chosen = prepareClientLocationId(input.id);
  if (!chosen.ok) throw new WorkMapStoreError("location-id-invalid");
  if (chosen.value) {
    const owner = db
      .prepare("SELECT work_history_id, occupant_id FROM work_history_locations WHERE id = ?")
      .get(chosen.value) as JsonObject | undefined;
    if (owner) {
      if (owner.work_history_id !== roleId || owner.occupant_id !== occupantId) {
        throw new WorkMapStoreError("location-id-taken");
      }
      const existing = readWorkMap(db, occupantId)
        .roles.find((item) => item.id === roleId)
        ?.locations.find((item) => item.id === chosen.value);
      if (existing) return { location: existing, added: false };
    }
  }
  const location = persistWorkMapLocation(db, occupantId, roleId, chosen.value ?? randomUUID(), input);
  logRoleEvent(db, occupantId, roleId, "places", `Added a place: ${location.label || location.address || "a site"}`);
  return { location, added: true };
}

export function updateWorkMapLocation(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  locationId: string,
  input: JsonObject,
): WorkMapLocation {
  requireRole(db, occupantId, roleId);
  requireLocation(db, occupantId, roleId, locationId);
  const location = persistWorkMapLocation(db, occupantId, roleId, locationId, input);
  logRoleEvent(db, occupantId, roleId, "places", `Changed a place: ${location.label || location.address || "a site"}`);
  return location;
}

export function removeWorkMapRole(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  uploadsDir: string,
  options: { removeEvents?: boolean } = {},
): void {
  const prepared = prepareWorkMapRoleDelete({ id: roleId });
  if (!prepared.ok) throw new WorkMapStoreError(prepared.error);
  const id = prepared.value.id;
  requireRole(db, occupantId, id);
  const files = db
    .prepare(
      `SELECT stored_name FROM work_history_media
       WHERE work_history_id = ? AND occupant_id = ? AND stored_name IS NOT NULL`,
    )
    .all(id, occupantId) as Array<{ stored_name: string }>;
  db.exec("BEGIN");
  try {
    db.prepare(
      `DELETE FROM work_history_media
       WHERE work_history_id = ? AND occupant_id = ?`,
    ).run(id, occupantId);
    db.prepare(
      `DELETE FROM work_history_linked_evidence
       WHERE work_history_id = ? AND occupant_id = ?`,
    ).run(id, occupantId);
    db.prepare(
      `DELETE FROM work_history_locations
       WHERE work_history_id = ? AND occupant_id = ?`,
    ).run(id, occupantId);
    db.prepare(
      `DELETE FROM work_history_details
       WHERE work_history_id = ? AND occupant_id = ?`,
    ).run(id, occupantId);
    db.prepare(
      `DELETE FROM role_contacts WHERE role_id = ? AND occupant_id = ?`,
    ).run(id, occupantId);
    db.prepare(
      `DELETE FROM role_shifts WHERE role_id = ? AND occupant_id = ?`,
    ).run(id, occupantId);
    db.prepare(
      `DELETE FROM role_shift_repeats WHERE role_id = ? AND occupant_id = ?`,
    ).run(id, occupantId);
    // What happened on the job's paydays goes with it; a schedule's moved paydays stay.
    db.prepare(`DELETE FROM payday_changes WHERE job_id = ? AND occupant_id = ?`).run(id, occupantId);
    // An event outlives its job unless the occupant chose to remove it too:
    // kept, it stays on Schedule without the job.
    db.prepare(
      options.removeEvents
        ? `DELETE FROM schedule_events WHERE role_id = ? AND occupant_id = ?`
        : `UPDATE schedule_events SET role_id = NULL WHERE role_id = ? AND occupant_id = ?`,
    ).run(id, occupantId);
    forgetRoleDocumentLinks(db, occupantId, id);
    forgetToolRoleLinks(db, occupantId, id);
    removeRoleEdits(db, occupantId, id);
    db.prepare(
      `DELETE FROM career_facts
       WHERE occupant_id = ? AND subject_id = ?`,
    ).run(occupantId, id);
    db.prepare(
      `UPDATE worklog_entries SET role_id = NULL
       WHERE occupant_id = ? AND role_id = ?`,
    ).run(occupantId, id);
    db.prepare(
      `DELETE FROM role_distinct_pairs
       WHERE occupant_id = ? AND (first_role_id = ? OR second_role_id = ?)`,
    ).run(occupantId, id, id);
    const removed = db
      .prepare(`DELETE FROM work_history WHERE id = ? AND occupant_id = ?`)
      .run(id, occupantId);
    if (removed.changes !== 1) throw new WorkMapStoreError("role-missing");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  for (const file of files) {
    try {
      unlinkSync(uploadPath(uploadsDir, file.stored_name));
    } catch {
      /* leftover file is harmless */
    }
  }
}

export function removeWorkMapLocation(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  locationId: string,
): void {
  requireRole(db, occupantId, roleId);
  requireLocation(db, occupantId, roleId, locationId);
  const gone = readLocations(db, occupantId, roleId).find((item) => item.id === locationId);
  db.prepare(
    `DELETE FROM work_history_locations
     WHERE id = ? AND work_history_id = ? AND occupant_id = ?`,
  ).run(locationId, roleId, occupantId);
  logRoleEvent(db, occupantId, roleId, "places", `Removed a place: ${gone?.label || gone?.address || "a site"}`);
}

export async function lookupNominatimPlace(
  query: string,
): Promise<WorkMapPlace | null> {
  const places = await lookupNominatimPlaces(query);
  return places[0] ?? null;
}

/** The place service answered with an error, so "nothing found" can't be trusted. */
export class PlaceLookupFailed extends Error {}

export async function lookupNominatimPlaces(
  query: string,
  /** Throw on a refused or failed request instead of answering "nothing found". */
  strict = false,
): Promise<WorkMapPlace[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "5");
  const response = await fetch(url, { headers: nominatimHeaders });
  if (!response.ok) {
    if (strict) throw new PlaceLookupFailed(`place lookup answered ${response.status}`);
    return [];
  }
  const hits = (await response.json()) as NominatimHit[];
  return hits.flatMap((hit) => {
    const place = placeFromNominatim(hit);
    return place ? [place] : [];
  });
}

export async function reverseNominatimPlace(
  latitude: number,
  longitude: number,
): Promise<WorkMapPlace | null> {
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("lat", String(latitude));
  url.searchParams.set("lon", String(longitude));
  const response = await fetch(url, { headers: nominatimHeaders });
  if (!response.ok) return null;
  return placeFromNominatim((await response.json()) as NominatimHit);
}

const nominatimHeaders = {
  "User-Agent": "Docier/0.0.1 (https://github.com/SoryAK/Docier)",
};

type NominatimHit = {
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: Record<string, string | undefined>;
};

function placeFromNominatim(hit: NominatimHit): WorkMapPlace | null {
  const latitude = Number(hit.lat);
  const longitude = Number(hit.lon);
  if (!hit.display_name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }
  return presentWorkMapPlace({
    name: hit.name,
    displayName: nominatimAddressLine(hit.address, hit.display_name),
    latitude,
    longitude,
  });
}

function persistWorkMapLocation(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  locationId: string,
  input: JsonObject,
): WorkMapLocation {
  const prepared = prepareWorkMapLocation(input);
  if (!prepared.ok) throw new WorkMapStoreError(prepared.error);
  const location: WorkMapLocation = { id: locationId, ...prepared.value };
  db.prepare(
    `INSERT INTO work_history_locations
      (id, work_history_id, occupant_id, label, address, latitude, longitude,
       kind, is_public, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       label = excluded.label,
       address = excluded.address,
       latitude = excluded.latitude,
       longitude = excluded.longitude,
       kind = excluded.kind,
       is_public = excluded.is_public`,
  ).run(
    location.id,
    roleId,
    occupantId,
    location.label,
    location.address,
    location.latitude,
    location.longitude,
    location.kind,
    Number(location.isPublic),
    new Date().toISOString(),
  );
  return location;
}

export function addWorkMapMedia(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
): WorkMapMedia {
  requireRole(db, occupantId, roleId);
  const url = text(input.url);
  if (!url) throw new WorkMapStoreError("media-url-required");
  const media: WorkMapMedia = {
    id: randomUUID(),
    kind:
      input.kind === "video" || input.kind === "attachment"
        ? input.kind
        : "photo",
    title: text(input.title) || "Career media",
    url,
    caption: text(input.caption),
    isPublic: input.isPublic === true,
  };
  db.prepare(
    `INSERT INTO work_history_media
      (id, work_history_id, occupant_id, kind, title, url, caption, is_public,
       stored_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
  ).run(
    media.id,
    roleId,
    occupantId,
    media.kind,
    media.title,
    media.url,
    media.caption,
    Number(media.isPublic),
    new Date().toISOString(),
  );
  logRoleEvent(db, occupantId, roleId, "photos", `Added ${media.kind === "video" ? "a video" : media.kind === "attachment" ? "a file" : "a photo"}: ${media.title}`);
  return media;
}

export function addWorkMapPhoto(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  uploadsDir: string,
  file: { type: string; bytes: Uint8Array; title?: string },
): WorkMapMedia {
  requireRole(db, occupantId, roleId);
  if (!isAvatarType(file.type) || file.bytes.byteLength === 0) {
    throw new WorkMapStoreError("photo-type");
  }
  if (file.bytes.byteLength > PROFILE_AVATAR_MAX_BYTES) {
    throw new WorkMapStoreError("photo-too-large");
  }
  const ext = avatarExtension(file.type);
  if (!ext) throw new WorkMapStoreError("photo-type");
  const id = randomUUID();
  const storedName = `media-${id}.${ext}`;
  mkdirSync(uploadsDir, { recursive: true });
  writeFileSync(uploadPath(uploadsDir, storedName), file.bytes);
  const media: WorkMapMedia = {
    id,
    kind: "photo",
    title: text(file.title) || "Photo",
    url: `/api/work-map/media/${id}`,
    caption: "",
    isPublic: false,
  };
  db.prepare(
    `INSERT INTO work_history_media
      (id, work_history_id, occupant_id, kind, title, url, caption, is_public,
       stored_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
  ).run(
    media.id,
    roleId,
    occupantId,
    media.kind,
    media.title,
    media.url,
    media.caption,
    storedName,
    new Date().toISOString(),
  );
  logRoleEvent(db, occupantId, roleId, "photos", "Added a photo");
  return media;
}

export function loadWorkMapMediaFile(
  db: DatabaseSync,
  occupantId: string,
  mediaId: string,
  uploadsDir: string,
): { bytes: Uint8Array; type: string } | null {
  const row = db
    .prepare(
      `SELECT stored_name FROM work_history_media
       WHERE id = ? AND occupant_id = ?`,
    )
    .get(mediaId, occupantId) as { stored_name: string | null } | undefined;
  const stored = row?.stored_name;
  if (!stored) return null;
  const type = stored.endsWith(".png")
    ? "image/png"
    : stored.endsWith(".webp")
      ? "image/webp"
      : stored.endsWith(".gif")
        ? "image/gif"
        : "image/jpeg";
  try {
    return {
      bytes: new Uint8Array(readFileSync(uploadPath(uploadsDir, stored))),
      type,
    };
  } catch {
    return null;
  }
}

export function setWorkMapMediaPublic(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  mediaId: string,
  isPublic: boolean,
): void {
  const updated = db
    .prepare(
      `UPDATE work_history_media SET is_public = ?
       WHERE id = ? AND work_history_id = ? AND occupant_id = ?`,
    )
    .run(Number(isPublic), mediaId, roleId, occupantId);
  if (updated.changes === 0) throw new WorkMapStoreError("media-missing");
  logRoleEvent(db, occupantId, roleId, "photos", isPublic ? "Showed a photo on your page" : "Hid a photo from your page");
}

export function removeWorkMapMedia(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  mediaId: string,
  uploadsDir: string,
): void {
  const row = db
    .prepare(
      `SELECT stored_name FROM work_history_media
       WHERE id = ? AND work_history_id = ? AND occupant_id = ?`,
    )
    .get(mediaId, roleId, occupantId) as
    | { stored_name: string | null }
    | undefined;
  if (!row) throw new WorkMapStoreError("media-missing");
  db.prepare(
    `DELETE FROM work_history_media
     WHERE id = ? AND work_history_id = ? AND occupant_id = ?`,
  ).run(mediaId, roleId, occupantId);
  logRoleEvent(db, occupantId, roleId, "photos", "Removed a photo");
  if (row.stored_name) {
    try {
      unlinkSync(uploadPath(uploadsDir, row.stored_name));
    } catch {
      /* leftover file is harmless */
    }
  }
}

export async function lookupLinkedPage(
  url: string,
  fetchPage: PageFetch,
): Promise<ReturnType<typeof linkedEvidenceFromPage>> {
  if (!isLinkedEvidenceUrl(url)) throw new WorkMapStoreError("url-invalid");
  let page: FetchedPage;
  try {
    page = await fetchPage(url);
  } catch {
    throw new WorkMapStoreError("page-unreachable");
  }
  const read = readLinkedPage(page.html);
  return linkedEvidenceFromPage({ url: page.url, title: read.title, meta: read.meta });
}

export async function addLinkedEvidence(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
  fetchPage: PageFetch,
): Promise<LinkedEvidence> {
  const role = readRole(db, occupantId, roleId);
  const prepared = prepareLinkedEvidence(input, role);
  if (!prepared.ok) throw new WorkMapStoreError(prepared.error);
  const id = randomUUID();
  const evidenceId = await captureLinkedPage(db, occupantId, id, prepared.value, fetchPage);
  db.prepare(
    `INSERT INTO work_history_linked_evidence
      (id, work_history_id, occupant_id, evidence_id, url, title, outlet,
       published_on, kind, contribution, credit, quote, timestamp, pin_json,
       is_public, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    roleId,
    occupantId,
    evidenceId,
    ...linkedEvidenceColumns(prepared.value),
    new Date().toISOString(),
  );
  await syncLinkedEvidenceFacts(db, occupantId, roleId, null, {
    evidenceId,
    pin: prepared.value.pin,
  });
  logRoleEvent(db, occupantId, roleId, "evidence", `Added evidence: ${prepared.value.title}`);
  return { id, evidenceId, ...prepared.value };
}

export async function updateLinkedEvidence(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  linkedId: string,
  input: JsonObject,
  fetchPage: PageFetch,
): Promise<LinkedEvidence> {
  const role = readRole(db, occupantId, roleId);
  const existing = requireLinkedEvidence(db, occupantId, roleId, linkedId);
  const prepared = prepareLinkedEvidence(input, role);
  if (!prepared.ok) throw new WorkMapStoreError(prepared.error);
  const evidenceId =
    existing.url === prepared.value.url && existing.evidenceId
      ? existing.evidenceId
      : await captureLinkedPage(db, occupantId, linkedId, prepared.value, fetchPage);
  db.prepare(
    `UPDATE work_history_linked_evidence SET
       evidence_id = ?, url = ?, title = ?, outlet = ?, published_on = ?,
       kind = ?, contribution = ?, credit = ?, quote = ?, timestamp = ?,
       pin_json = ?, is_public = ?
     WHERE id = ? AND work_history_id = ? AND occupant_id = ?`,
  ).run(
    evidenceId,
    ...linkedEvidenceColumns(prepared.value),
    linkedId,
    roleId,
    occupantId,
  );
  await syncLinkedEvidenceFacts(db, occupantId, roleId, existing, {
    evidenceId,
    pin: prepared.value.pin,
  });
  logRoleEvent(db, occupantId, roleId, "evidence", `Changed evidence: ${prepared.value.title}`);
  return { id: linkedId, evidenceId, ...prepared.value };
}

export async function removeLinkedEvidence(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  linkedId: string,
): Promise<void> {
  const prepared = prepareLinkedEvidenceDelete({ id: linkedId });
  if (!prepared.ok) throw new WorkMapStoreError(prepared.error);
  requireRole(db, occupantId, roleId);
  const existing = requireLinkedEvidence(db, occupantId, roleId, prepared.value.id);
  db.prepare(
    `DELETE FROM work_history_linked_evidence
     WHERE id = ? AND work_history_id = ? AND occupant_id = ?`,
  ).run(prepared.value.id, roleId, occupantId);
  await syncLinkedEvidenceFacts(db, occupantId, roleId, existing, null);
  logRoleEvent(db, occupantId, roleId, "evidence", `Removed evidence: ${existing.title}`);
}

async function captureLinkedPage(
  db: DatabaseSync,
  occupantId: string,
  linkedId: string,
  value: PreparedLinkedEvidence,
  fetchPage: PageFetch,
): Promise<string | null> {
  let page: FetchedPage;
  try {
    page = await fetchPage(value.url);
  } catch {
    return null;
  }
  const read = readLinkedPage(page.html);
  return saveEvidence(db, occupantId, {
    sourceType: "link",
    sourceRef: `link:${linkedId}:${randomUUID()}`,
    title: value.title,
    content: {
      url: value.url,
      finalUrl: page.url,
      contentType: page.contentType,
      fetchedAt: new Date().toISOString(),
      title: read.title,
      meta: read.meta,
      text: read.text,
    },
  }).id;
}

async function syncLinkedEvidenceFacts(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  before: Pick<LinkedEvidence, "evidenceId" | "pin"> | null,
  after: Pick<LinkedEvidence, "evidenceId" | "pin"> | null,
) {
  await commitOccupantFactOperations(
    db,
    occupantId,
    "Link evidence to an achievement",
    planLinkedEvidenceFacts({
      roleId,
      facts: readCareerMemory(db, occupantId).facts,
      before,
      after,
    }),
  );
}

function linkedEvidenceColumns(value: PreparedLinkedEvidence) {
  return [
    value.url,
    value.title,
    value.outlet,
    value.publishedOn,
    value.kind,
    value.contribution,
    value.credit,
    value.quote,
    value.timestamp,
    JSON.stringify(value.pin),
    Number(value.isPublic),
  ] as const;
}

function readRole(db: DatabaseSync, occupantId: string, roleId: string): WorkMapRole {
  const row = db
    .prepare(
      `SELECT id, kind, title, company, location, start_date, end_date,
              is_current, description, achievements_json, career_group
       FROM work_history WHERE id = ? AND occupant_id = ?`,
    )
    .get(roleId, occupantId) as JsonObject | undefined;
  if (!row) throw new WorkMapStoreError("role-missing");
  return mapRole(db, occupantId, row);
}

function requireLinkedEvidence(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  linkedId: string,
): LinkedEvidence {
  const found = readLinkedEvidence(db, occupantId, roleId).find(
    (item) => item.id === linkedId,
  );
  if (!found) throw new WorkMapStoreError("linked-evidence-missing");
  return found;
}

/**
 * A role's linked evidence, each pin read against the role's achievements as
 * they are now (see `resolveAchievementPin`). A pin that changed on reading is
 * saved, so older statement pins get their achievement's id once.
 */
function readLinkedEvidence(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  achievements?: { achievements: string[]; achievementIds: string[] },
): LinkedEvidence[] {
  const items = readStoredLinkedEvidence(db, occupantId, roleId);
  if (!achievements) return items;
  const save = db.prepare("UPDATE work_history_linked_evidence SET pin_json = ? WHERE id = ? AND occupant_id = ?");
  return items.map((item) => {
    const pin = resolveAchievementPin(item.pin, achievements.achievements, achievements.achievementIds);
    if (JSON.stringify(pin) !== JSON.stringify(item.pin)) {
      save.run(JSON.stringify(pin), item.id, occupantId);
      return { ...item, pin };
    }
    return item;
  });
}

function readStoredLinkedEvidence(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
): LinkedEvidence[] {
  return (
    db
      .prepare(
        `SELECT id, evidence_id, url, title, outlet, published_on, kind,
                contribution, credit, quote, timestamp, pin_json, is_public
         FROM work_history_linked_evidence
         WHERE work_history_id = ? AND occupant_id = ? ORDER BY created_at, rowid`,
      )
      .all(roleId, occupantId) as JsonObject[]
  ).map((row) => ({
    id: String(row.id),
    evidenceId: row.evidence_id ? String(row.evidence_id) : null,
    url: String(row.url),
    title: String(row.title),
    outlet: String(row.outlet),
    publishedOn: String(row.published_on),
    kind: LINKED_EVIDENCE_KINDS.find((kind) => kind === row.kind) ?? "article",
    contribution: String(row.contribution),
    credit: row.credit === "names-me" ? "names-me" : "about-my-work",
    quote: String(row.quote),
    timestamp: String(row.timestamp),
    pin: parsePin(row.pin_json),
    isPublic: Number(row.is_public) === 1,
  }));
}

function parsePin(value: unknown): LinkedEvidence["pin"] {
  try {
    const pin = JSON.parse(String(value)) as unknown;
    if (!isObject(pin)) return null;
    if (pin.kind === "event" && typeof pin.id === "string") {
      return { kind: "event", id: pin.id };
    }
    if (pin.kind === "achievement" && typeof pin.statement === "string") {
      return typeof pin.id === "string" && pin.id
        ? { kind: "achievement", id: pin.id, statement: pin.statement }
        : { kind: "achievement", statement: pin.statement };
    }
    return null;
  } catch {
    return null;
  }
}

export function settingsRevision(stored: string | null, now = new Date().toISOString()): string {
  if (stored !== now) return now;
  const bumped = new Date(Date.parse(now) + 1).toISOString();
  return bumped === now ? `${now}.1` : bumped;
}

/** Moves the publication settings' revision without changing them, so a save prepared before now is refused. */
function bumpWorkMapSettingsRevision(db: DatabaseSync, occupantId: string) {
  const stored = readWorkMapSettingsUpdatedAt(db, occupantId);
  if (stored === null) return;
  db.prepare("UPDATE work_map_publication_settings SET updated_at = ? WHERE occupant_id = ?").run(settingsRevision(stored), occupantId);
}

export function readWorkMapSettingsUpdatedAt(
  db: DatabaseSync,
  occupantId: string,
): string | null {
  const row = db
    .prepare(
      "SELECT updated_at FROM work_map_publication_settings WHERE occupant_id = ?",
    )
    .get(occupantId) as { updated_at: string } | undefined;
  return row?.updated_at ?? null;
}

export function readWorkMapSettings(
  db: DatabaseSync,
  occupantId: string,
): WorkMapPublicationSettings {
  const row = db
    .prepare(
      "SELECT settings_json FROM work_map_publication_settings WHERE occupant_id = ?",
    )
    .get(occupantId) as { settings_json: string } | undefined;
  if (row) {
    const parsed = JSON.parse(row.settings_json) as WorkMapPublicationSettings;
    const saved = { ...parsed, hiddenGroups: Array.isArray(parsed.hiddenGroups) ? parsed.hiddenGroups : [] };
    // Saved before Tools was a section: the owner never chose to leave it out.
    // Each tool still has its own switch, so only the ones they picked show.
    if (!saved.toolsOffered && !saved.sections.includes("tools")) return { ...saved, sections: [...saved.sections, "tools"] };
    return saved;
  }
  const profile = readProfile(db, occupantId);
  return {
    slug: normalizeSlug(profile.fullName) || "career-map",
    targetRole: profile.headline,
    theme: "dark",
    visibility: "unlisted",
    sections: [
      "profile",
      "history",
      "map",
      "milestones",
      "media",
      "evidence",
      "skills",
      "tools",
      "contact",
    ],
    hideCurrentEmployer: false,
    showExactLocations: false,
    expiresAt: null,
    hiddenGroups: [],
  };
}

export async function saveWorkMapSettings(
  db: DatabaseSync,
  occupantId: string,
  input: JsonObject,
): Promise<WorkMapPublicationSettings> {
  const current = readWorkMapSettings(db, occupantId);
  const allowedSections = new Set([
    "profile",
    "history",
    "map",
    "milestones",
    "media",
    "evidence",
    "skills",
    "tools",
    "contact",
  ]);
  const settings: WorkMapPublicationSettings = {
    slug: normalizeSlug(text(input.slug) || current.slug),
    targetRole:
      "targetRole" in input ? text(input.targetRole) : current.targetRole,
    theme:
      input.theme === "light" || input.theme === "system"
        ? input.theme
        : "dark",
    visibility:
      input.visibility === "public" ||
      input.visibility === "access-controlled" ||
      input.visibility === "stealth" ||
      input.visibility === "anonymous" ||
      input.visibility === "private"
        ? input.visibility
        : "unlisted",
    sections: Array.isArray(input.sections)
      ? (input.sections.filter(
          (section): section is WorkMapPublicationSettings["sections"][number] =>
            typeof section === "string" && allowedSections.has(section),
        ) as WorkMapPublicationSettings["sections"])
      : current.sections,
    hideCurrentEmployer:
      typeof input.hideCurrentEmployer === "boolean"
        ? input.hideCurrentEmployer
        : current.hideCurrentEmployer,
    showExactLocations:
      typeof input.showExactLocations === "boolean"
        ? input.showExactLocations
        : current.showExactLocations,
    expiresAt:
      "expiresAt" in input ? text(input.expiresAt) || null : current.expiresAt,
    toolsOffered: true,
    hiddenGroups: Array.isArray(input.hiddenGroups)
      ? [...new Set(input.hiddenGroups.filter((group): group is string => typeof group === "string").map(careerGroupKey).filter(Boolean))]
      : (current.hiddenGroups ?? []),
  };
  if (!settings.slug) throw new WorkMapStoreError("slug-required");
  const storedUpdatedAt = readWorkMapSettingsUpdatedAt(db, occupantId);
  if ("updatedAt" in input && input.updatedAt !== storedUpdatedAt) {
    throw new WorkMapStoreError("revision-stale");
  }
  const operations = planWorkMapPublicationSettings({
    current,
    next: settings,
  });
  const now = settingsRevision(storedUpdatedAt);
  if (operations.length === 0) return settings;
  const minted = await mintOccupantApproval(occupantId, {
    purpose: "Update Work Map publication settings",
    destination: "work-map:publication-settings",
    operations,
    now,
  });
  db.exec("BEGIN");
  try {
    persistApprovedChange(db, minted.changeSet, minted.hash, minted.approval);
    const json = JSON.stringify(settings);
    if ("updatedAt" in input) {
      const written =
        storedUpdatedAt === null
          ? db
              .prepare(
                `INSERT INTO work_map_publication_settings
                  (occupant_id, settings_json, updated_at)
                 VALUES (?, ?, ?)
                 ON CONFLICT(occupant_id) DO NOTHING`,
              )
              .run(occupantId, json, now)
          : db
              .prepare(
                `UPDATE work_map_publication_settings
                 SET settings_json = ?, updated_at = ?
                 WHERE occupant_id = ? AND updated_at = ?`,
              )
              .run(json, now, occupantId, storedUpdatedAt);
      if (Number(written.changes) !== 1) throw new WorkMapStoreError("revision-stale");
    } else {
      db.prepare(
        `INSERT INTO work_map_publication_settings
          (occupant_id, settings_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(occupant_id) DO UPDATE SET
           settings_json = excluded.settings_json,
           updated_at = excluded.updated_at`,
      ).run(occupantId, json, now);
    }
    persistAuditEvent(db, {
      id: randomUUID(),
      occupantId,
      eventType: "publication-settings-updated",
      entityType: "work-map-publication-settings",
      entityId: occupantId,
      changeSetId: minted.changeSet.id,
      approvalId: minted.approval.id,
      detail: { from: current, to: settings },
      occurredAt: now,
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return settings;
}

export function composeWorkMapSnapshot(
  db: DatabaseSync,
  occupantId: string,
  options: { previewLocations?: boolean } = {},
): WorkMapSnapshot {
  const source = readWorkMap(db, occupantId);
  const profile = readProfile(db, occupantId);
  const tools = listTools(db, occupantId);
  const createdAt = new Date().toISOString();
  // Tools count only when some are shown, so pages from before tools aren't marked changed.
  const shownTools = source.settings.sections.includes("tools") ? careerPageTools(tools, source.roles) : [];
  const sourceFingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        // Goes up when the published page's shape changes, so every page published
        // before is marked changed once. 2: each role carries its own dates.
        pageFormat: 2,
        profile,
        roles: source.roles,
        skills: source.skills,
        // Likewise the Tools section itself, so it joining the defaults doesn't mark a page changed.
        settings: publicationFingerprintSettings(
          shownTools.length
            ? source.settings
            : { ...source.settings, sections: source.settings.sections.filter((section) => section !== "tools") },
        ),
        ...(shownTools.length ? { tools: shownTools } : {}),
        // Counted only when shown, so a page published before it carried the photo is marked changed.
        ...(publishesProfilePhoto(source.settings, profile.avatarUrl) ? { profilePhoto: true } : {}),
      }),
    )
    .digest("hex");
  return buildWorkMapSnapshot({
    id: randomUUID(),
    occupantId,
    profile,
    roles: source.roles,
    skills: source.skills,
    tools,
    settings: source.settings,
    sourceFingerprint,
    createdAt,
    previewLocations: options.previewLocations,
  });
}

export function createWorkMapSnapshot(
  db: DatabaseSync,
  occupantId: string,
): WorkMapSnapshot {
  const snapshot = composeWorkMapSnapshot(db, occupantId);
  db.prepare(
    `INSERT INTO work_map_snapshots
      (id, occupant_id, slug, snapshot_json, source_fingerprint, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    snapshot.id,
    occupantId,
    snapshot.slug,
    JSON.stringify(snapshot),
    snapshot.sourceFingerprint,
    snapshot.createdAt,
  );
  return snapshot;
}

function mapRole(
  db: DatabaseSync,
  occupantId: string,
  row: JsonObject,
): WorkMapRole {
  const { storedLinks, ...achievementFields } = roleAchievements(db, occupantId, String(row.id), row.achievements_json);
  const onRole = roleLinkTargets(db, occupantId, String(row.id));
  return {
    achievementLinks: storedLinks.map((links) => liveAchievementLinks(links, onRole)),
    id: String(row.id),
    kind:
      row.kind === "school"
        ? "school"
        : row.kind === "internship"
          ? "internship"
          : "job",
    title: String(row.title),
    organization: String(row.company),
    locationLabel: String(row.location),
    careerGroup: String(row.career_group ?? ""),
    startDate: String(row.start_date),
    endDate: String(row.end_date),
    isCurrent: Number(row.is_current) === 1,
    currentConfirmedAt: row.current_confirmed_at ? String(row.current_confirmed_at) : null,
    datesRevision: Number(row.dates_revision ?? 0),
    description: String(row.description),
    ...achievementFields,
    factId: null,
    factVersion: null,
    evidenceIds: [],
    claims: [],
    locations: readLocations(db, occupantId, String(row.id)),
    media: readMedia(db, occupantId, String(row.id)),
    linkedEvidence: readLinkedEvidence(db, occupantId, String(row.id), achievementFields),
    details: readDetails(db, occupantId, String(row.id)),
    people: readRolePeople(db, occupantId, String(row.id)),
    documents: readRoleDocuments(db, occupantId, String(row.id)),
    edits: readRoleEdits(db, occupantId, String(row.id), {
      fields: readRoleFields(db, occupantId, String(row.id))!,
      details: readDetails(db, occupantId, String(row.id)),
    }),
    ...canvasBoardsField(db, occupantId, String(row.id)),
  };
}

function canvasBoardsField(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
): { canvasBoards?: NonNullable<ReturnType<typeof readCanvasBoards>>; canvasRevision: number } {
  const record = readRoleCanvasRecord(db, occupantId, roleId);
  return {
    ...(record.boards.length ? { canvasBoards: record.boards } : {}),
    canvasRevision: record.revision,
  };
}

export function saveWorkMapCanvasBoards(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  input: JsonObject,
): { boards: NonNullable<ReturnType<typeof readCanvasBoards>>; revision: number } {
  const boards = readCanvasBoards(input.boards);
  if (!boards) throw new WorkMapStoreError("canvas-invalid");
  return writeRoleCanvas(
    db,
    occupantId,
    roleId,
    boards,
    typeof input.revision === "number" ? input.revision : undefined,
  );
}

export function readStudyBoards(db: DatabaseSync, occupantId: string) {
  const row = db
    .prepare(`SELECT boards_json FROM canvas_library WHERE occupant_id = ?`)
    .get(occupantId) as { boards_json: string } | undefined;
  if (!row) return [];
  let parsed: unknown = [];
  try {
    parsed = JSON.parse(row.boards_json);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return [];
  return readCanvasBoards(parsed) ?? [];
}

export function saveSharedCanvas(db: DatabaseSync, occupantId: string, input: JsonObject) {
  if (!Array.isArray(input.boards)) throw new WorkMapStoreError("canvas-invalid");
  const boards = input.boards.length === 0 ? [] : readCanvasBoards(input.boards);
  if (!boards) throw new WorkMapStoreError("canvas-invalid");
  if (typeof input.revision !== "number") throw new WorkMapStoreError("revision-stale");
  const roleRevisions = readRoleRevisions(input.roleRevisions);
  const roleRows = db
    .prepare(`SELECT id FROM work_history WHERE occupant_id = ?`)
    .all(occupantId) as { id: string }[];
  const roleIds = new Set(roleRows.map((row) => row.id));
  const studies = boards.filter((board) => !roleIds.has(board.id));
  const owned = boards.filter((board) => roleIds.has(board.id));
  const incoming = new Set(boards.map((board) => board.id));
  for (const board of owned) {
    if (!roleRevisions.has(board.id)) throw new WorkMapStoreError("revision-stale");
  }
  for (const roleId of roleRevisions.keys()) {
    if (!roleIds.has(roleId)) throw new WorkMapStoreError("revision-stale");
  }
  db.exec("BEGIN");
  try {
    const library = writeStudyBoards(
      db,
      occupantId,
      studies,
      input.revision,
      typeof input.basedOn === "number" ? input.basedOn : undefined,
    );
    const savedRoles: Record<string, number> = {};
    for (const board of owned) {
      const existing = readRoleCanvasRecord(db, occupantId, board.id).boards;
      const kept = existing.filter((item) => item.id !== board.id && !incoming.has(item.id));
      const saved = writeRoleCanvas(
        db,
        occupantId,
        board.id,
        [board, ...kept],
        roleRevisions.get(board.id),
      );
      savedRoles[board.id] = saved.revision;
    }
    db.exec("COMMIT");
    return { boards, revision: library.revision, roleRevisions: savedRoles };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function readRoleRevisions(value: unknown): Map<string, number> {
  if (value == null) return new Map();
  if (typeof value !== "object" || Array.isArray(value)) throw new WorkMapStoreError("canvas-invalid");
  const revisions = new Map<string, number>();
  for (const [id, revision] of Object.entries(value)) {
    if (!id || typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) {
      throw new WorkMapStoreError("canvas-invalid");
    }
    revisions.set(id, revision);
  }
  return revisions;
}

export function saveCanvasAction(
  db: DatabaseSync,
  occupantId: string,
  input: JsonObject,
):
  | { ok: true; board: CanvasBoard; boards: CanvasBoard[]; revision: number }
  | { ok: false; error: string; revision: number } {
  const scope = input.scope === "study" ? "study" : input.scope === "role" ? "role" : null;
  const boardId = typeof input.boardId === "string" ? input.boardId : "";
  const action = readCanvasWrite(input.action);
  if (!scope || !boardId || typeof input.revision !== "number" || !action) {
    return { ok: false, error: "canvas-invalid", revision: 0 };
  }
  if (scope === "role") {
    const roleId = typeof input.roleId === "string" ? input.roleId : "";
    const record = roleId ? readRoleCanvasRecord(db, occupantId, roleId) : null;
    if (!roleId || !record || record.missing) return { ok: false, error: "role-missing", revision: 0 };
    const applied = applyCanvasSave({
      boards: record.boards,
      revision: record.revision,
      expectedRevision: input.revision,
      boardId,
      action,
    });
    if (!applied.ok) return applied;
    const saved = writeRoleCanvas(db, occupantId, roleId, applied.boards, input.revision);
    return { ok: true, board: applied.board, boards: saved.boards, revision: saved.revision };
  }
  const studies = readStudyBoards(db, occupantId);
  const revision = readStudyRevision(db, occupantId);
  const applied = applyCanvasSave({
    boards: studies,
    revision,
    expectedRevision: input.revision,
    boardId,
    action,
  });
  if (!applied.ok) return applied;
  const saved = writeStudyBoards(db, occupantId, applied.boards, input.revision);
  return { ok: true, board: applied.board, boards: saved.boards, revision: saved.revision };
}

function readRoleCanvasRecord(db: DatabaseSync, occupantId: string, roleId: string) {
  const row = db
    .prepare(
      `SELECT canvas_boards_json, canvas_revision FROM work_history
       WHERE id = ? AND occupant_id = ?`,
    )
    .get(roleId, occupantId) as { canvas_boards_json: string; canvas_revision: number } | undefined;
  if (!row) return { boards: [], revision: 0, missing: true };
  let boards: CanvasBoard[] = [];
  try {
    const parsed = JSON.parse(row.canvas_boards_json) as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) boards = readCanvasBoards(parsed) ?? [];
  } catch {
    boards = [];
  }
  return { boards, revision: Number(row.canvas_revision) || 0, missing: false };
}

function writeRoleCanvas(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  boards: CanvasBoard[],
  expected?: number,
) {
  const current = readRoleCanvasRecord(db, occupantId, roleId);
  if (current.missing) throw new WorkMapStoreError("role-missing");
  if (expected !== undefined && expected !== current.revision) throw new WorkMapStoreError("revision-stale");
  const next = current.revision + 1;
  const result = db
    .prepare(
      `UPDATE work_history SET canvas_boards_json = ?, canvas_revision = ?
       WHERE id = ? AND occupant_id = ? AND canvas_revision = ?`,
    )
    .run(JSON.stringify(boards), next, roleId, occupantId, current.revision);
  if (Number(result.changes) !== 1) throw new WorkMapStoreError("revision-stale");
  return { boards, revision: next };
}

function readStudyRevision(db: DatabaseSync, occupantId: string) {
  const row = db
    .prepare(`SELECT revision FROM canvas_library WHERE occupant_id = ?`)
    .get(occupantId) as { revision: number } | undefined;
  return row ? Number(row.revision) || 0 : 0;
}

function readRestoredRevision(db: DatabaseSync, occupantId: string) {
  const row = db
    .prepare(`SELECT restored_revision FROM canvas_library WHERE occupant_id = ?`)
    .get(occupantId) as { restored_revision: number } | undefined;
  return row ? Number(row.restored_revision) || 0 : 0;
}

function writeStudyBoards(
  db: DatabaseSync,
  occupantId: string,
  boards: CanvasBoard[],
  expected?: number,
  /**
   * The revision the saving window first loaded. A window catching up after a
   * stale save adopts newer revisions, but where it started stays put, so a
   * restore in between is still noticed.
   */
  basedOn?: number,
) {
  const current = readStudyRevision(db, occupantId);
  const restored = readRestoredRevision(db, occupantId);
  if (expected !== undefined && (expected < restored || (basedOn !== undefined && basedOn < restored))) {
    // Made before a backup was restored: not to be merged into what the restore put back.
    throw new WorkMapStoreError("restored");
  }
  if (expected !== undefined && expected !== current) throw new WorkMapStoreError("revision-stale");
  const next = current + 1;
  const json = JSON.stringify(boards);
  const existing = db
    .prepare(`SELECT occupant_id FROM canvas_library WHERE occupant_id = ?`)
    .get(occupantId);
  if (!existing) {
    db.prepare(
      `INSERT INTO canvas_library (occupant_id, boards_json, revision) VALUES (?, ?, ?)`,
    ).run(occupantId, json, next);
    return { boards, revision: next };
  }
  const result = db
    .prepare(
      `UPDATE canvas_library SET boards_json = ?, revision = ?
       WHERE occupant_id = ? AND revision = ?`,
    )
    .run(json, next, occupantId, current);
  if (Number(result.changes) !== 1) throw new WorkMapStoreError("revision-stale");
  return { boards, revision: next };
}

function readDetails(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
): WorkMapRoleDetails {
  const row = db
    .prepare(
      `SELECT details_json FROM work_history_details
       WHERE work_history_id = ? AND occupant_id = ?`,
    )
    .get(roleId, occupantId) as { details_json: string } | undefined;
  return row
    ? normalizeWorkMapDetails(JSON.parse(row.details_json) as Partial<WorkMapRoleDetails>)
    : structuredClone(EMPTY_WORK_MAP_DETAILS);
}

function readLocations(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
): WorkMapLocation[] {
  return (
    db
      .prepare(
        `SELECT id, label, address, latitude, longitude, kind, is_public
         FROM work_history_locations
         WHERE work_history_id = ? AND occupant_id = ? ORDER BY created_at`,
      )
      .all(roleId, occupantId) as JsonObject[]
  ).map((row) => ({
    id: String(row.id),
    label: String(row.label),
    address: String(row.address),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    kind: parseLocationKind(row.kind),
    isPublic: Number(row.is_public) === 1,
  }));
}

function readMedia(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
): WorkMapMedia[] {
  return (
    db
      .prepare(
        `SELECT id, kind, title, url, caption, is_public
         FROM work_history_media
         WHERE work_history_id = ? AND occupant_id = ? ORDER BY created_at`,
      )
      .all(roleId, occupantId) as JsonObject[]
  ).map((row) => ({
    id: String(row.id),
    kind:
      row.kind === "video" || row.kind === "attachment"
        ? row.kind
        : "photo",
    title: String(row.title),
    url: String(row.url),
    caption: String(row.caption),
    isPublic: Number(row.is_public) === 1,
  }));
}

function requireRole(db: DatabaseSync, occupantId: string, roleId: string) {
  if (
    !db
      .prepare("SELECT id FROM work_history WHERE id = ? AND occupant_id = ?")
      .get(roleId, occupantId)
  ) {
    throw new WorkMapStoreError("role-missing");
  }
}

function requireLocation(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  locationId: string,
) {
  if (
    !db
      .prepare(
        `SELECT id FROM work_history_locations
         WHERE id = ? AND work_history_id = ? AND occupant_id = ?`,
      )
      .get(locationId, roleId, occupantId)
  ) {
    throw new WorkMapStoreError("location-missing");
  }
}

function momentsOrCurrent(
  value: unknown,
  current: WorkMapMoment[],
): WorkMapMoment[] {
  if (!Array.isArray(value)) return current;
  return value.filter(isObject).map((moment) => ({
    id: text(moment.id) || randomUUID(),
    date: text(moment.date),
    title: text(moment.title),
    detail: text(moment.detail),
    isPublic: moment.isPublic === true,
  }));
}

function arrayOrCurrent(value: unknown, current: string[]) {
  return Array.isArray(value) ? stringArray(value) : current;
}

function shareOrCurrent(value: unknown, current: WorkMapShare): WorkMapShare {
  if (!isObject(value)) return current;
  return {
    growth: boolOr(value.growth, current.growth),
    departure: boolOr(value.departure, current.departure),
    schedule: boolOr(value.schedule, current.schedule),
    benefits: boolOr(value.benefits, current.benefits),
    paidTimeOff: boolOr(value.paidTimeOff, current.paidTimeOff),
    environment: boolOr(value.environment, current.environment),
    workplaceRating: boolOr(value.workplaceRating, current.workplaceRating),
    equipment: boolOr(value.equipment, current.equipment),
    uniform: boolOr(value.uniform, current.uniform),
    team: boolOr(value.team, current.team),
  };
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
}

function roleAchievements(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  raw: unknown,
): {
  achievements: string[];
  achievementIds: string[];
  achievementDates: string[];
  achievementTitles: string[];
  storedLinks: Array<AchievementLinks | undefined>;
} {
  const stored = readRoleAchievements(raw, randomUUID);
  if (stored.changed) {
    db.prepare(
      `UPDATE work_history SET achievements_json = ? WHERE id = ? AND occupant_id = ?`,
    ).run(JSON.stringify(stored.items), roleId, occupantId);
  }
  return {
    achievements: stored.items.map((item) => item.statement),
    achievementIds: stored.items.map((item) => item.id),
    achievementDates: stored.items.map((item) => item.date ?? ""),
    achievementTitles: stored.items.map((item) => item.title ?? ""),
    storedLinks: stored.items.map((item) => item.links),
  };
}

/**
 * Changes one achievement's month (`date`) and what it's linked to (`links`).
 * Only the keys sent change. Links must be to people, moments, and places on
 * this role. Its wording changes with the role, so facts stay in step.
 */
export function updateRoleAchievement(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  achievementId: string,
  input: JsonObject,
): { id: string; title: string; date: string; links: AchievementLinks } {
  requireRole(db, occupantId, roleId);
  const date = "date" in input ? prepareAchievementDate(input.date) : null;
  if (date && !date.ok) throw new WorkMapStoreError(date.error);
  const links = "links" in input ? prepareAchievementLinks(input.links) : null;
  if (links && !links.ok) throw new WorkMapStoreError(links.error);
  const title = "title" in input ? prepareAchievementTitle(input.title) : null;
  if (title && !title.ok) throw new WorkMapStoreError(title.error);
  if (links?.ok) {
    const onRole = roleLinkTargets(db, occupantId, roleId);
    const missing =
      links.value.people.some((id) => !onRole.people.includes(id)) ||
      links.value.moments.some((id) => !onRole.moments.includes(id)) ||
      links.value.places.some((id) => !onRole.places.includes(id));
    if (missing) throw new WorkMapStoreError("link-missing");
  }
  const beforeFields = readRoleFields(db, occupantId, roleId)!;
  const row = db
    .prepare("SELECT achievements_json FROM work_history WHERE id = ? AND occupant_id = ?")
    .get(roleId, occupantId) as { achievements_json: string };
  const items = readRoleAchievements(row.achievements_json, randomUUID).items;
  const index = items.findIndex((item) => item.id === achievementId);
  if (index < 0) throw new WorkMapStoreError("achievement-missing");
  const current = items[index]!;
  const nextDate = date?.ok ? date.value : current.date ?? "";
  const nextTitle = title?.ok ? title.value : current.title ?? "";
  const nextLinks = links?.ok ? links.value : current.links;
  const hasLinks = nextLinks && (nextLinks.people.length || nextLinks.moments.length || nextLinks.places.length || nextLinks.skills.length);
  items[index] = {
    id: current.id,
    statement: current.statement,
    ...(nextTitle ? { title: nextTitle } : {}),
    ...(nextDate ? { date: nextDate } : {}),
    ...(hasLinks ? { links: nextLinks } : {}),
  };
  db.prepare("UPDATE work_history SET achievements_json = ? WHERE id = ? AND occupant_id = ?").run(
    JSON.stringify(items),
    roleId,
    occupantId,
  );
  recordFieldsEdit(db, occupantId, roleId, beforeFields, readRoleFields(db, occupantId, roleId)!);
  return { id: achievementId, title: nextTitle, date: nextDate, links: nextLinks ?? { people: [], moments: [], places: [], skills: [] } };
}

/** The people, moments, and places on a role, that its achievements can link to. */
function roleLinkTargets(db: DatabaseSync, occupantId: string, roleId: string) {
  const details = readDetails(db, occupantId, roleId);
  return {
    people: (
      db.prepare("SELECT id FROM role_contacts WHERE occupant_id = ? AND role_id = ?").all(occupantId, roleId) as Array<{ id: string }>
    ).map((row) => row.id),
    moments: [...(details.milestones ?? []), ...(details.events ?? [])].map((moment) => moment.id),
    places: readLocations(db, occupantId, roleId).map((location) => location.id),
  };
}

function parseLocationKind(value: unknown): WorkMapLocation["kind"] {
  return value === "site" || value === "client" || value === "travel"
    ? value
    : "primary";
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function linkOrCurrent(value: unknown, current: string, present: boolean): string {
  if (!present) return current;
  const next = text(value);
  if (!next) return "";
  const link = workMapLink(next);
  if (!link) throw new WorkMapStoreError("url-invalid");
  return link;
}

function isObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export class WorkMapStoreError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
