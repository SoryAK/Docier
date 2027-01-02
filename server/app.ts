import { answerReceivedAsk, readReceivedAsk, ReceivedAskError } from "./received-asks";
import { linkRolePerson, RolePeopleError, unlinkRolePerson, updateRolePersonLink } from "./role-people";
import { linkRoleDocument, RoleDocumentError, unlinkRoleDocument, uploadRoleDocument } from "./role-documents";
import {
  ToolError,
  addToolPhotos,
  bulkChangeTools,
  duplicateTool,
  setPhotoOrder,
  createTool,
  listTools,
  loadToolPhoto,
  removeTool,
  removeToolPhoto,
  setToolCover,
  setPhotoFraming,
  createKit,
  listKits,
  removeKit,
  renameKit,
  toolsFromPhotos,
  updateTool,
  type ToolPhotoFile,
} from "./personal-tools";
import { Hono, type Context } from "hono";
import type { DatabaseSync } from "node:sqlite";
import { BACKUP_PASSWORD_MIN, PLAIN_BACKUP_NAME, PROTECTED_BACKUP_NAME, isFrameTarget, pageAllowsFrame, PRODUCT, type ApplicationStage } from "../core/index";
import {
  isHttpUrl,
  normalizeBaseUrl,
} from "../core/model-connection";
import { preparePortRange } from "../core/model-onboarding";
import { localScanPorts, scanLocalModels } from "./local-scan";
import {
  parseExtractedResume,
  parseHistoryResumeId,
  type ExtractedResume,
} from "../core/resume-extract";
import { parseFirstRunUpdate } from "../core/first-run";
import { evidenceLinksFit, parseHistoryEvidence, parseHistoryRoleIds } from "../core/resume-compare";
import {
  completeOpenAiChat,
  listOpenAiCompatModels,
  type CompleteFn,
} from "./openai-compat";
import { describeModelFailure } from "../core/model-failure";

/** How long a model gets to answer the test prompt, loading included. */
const MODEL_TEST_TIMEOUT_MS = 120_000;
import { pingDatabase } from "./db";
import { RelayTransportError } from "./relay-client";
import {
  RequestStoreError,
  clearFinishedSent,
  clearSent,
  createRequest,
  listRequests,
  markRequestsSeen,
  removeRequest,
  requestEmail,
  updateRequest,
  withdrawRequest,
  type RequestRelay,
} from "./requests";
import {
  ContactPhotoError,
  contactPhotoFile,
  deleteContactPhotoFile,
  loadContactPhoto,
  removeContactPhoto,
  storeContactPhoto,
} from "./contact-photos";
import {
  answerReceived,
  clearFinishedReceived,
  clearReceived,
  deleteReceived,
  listReceived,
  pullReceived,
  receivedEmail,
} from "./received-requests";
import {
  AccessStoreError,
  accessEmail,
  changeAccess,
  listAccess,
  pullOpens,
  readAccessPage,
  recordActivity,
  removeAccess,
  renameAccess,
  restoreAccess,
  revokeAccess,
  shareAccess,
} from "./access";
import { DistinctPairError, listDistinctPairs, markDistinctPair, unmarkDistinctPair } from "./distinct-roles";
import { localGuard } from "./local-guard";
import { UPLOAD_MAX_BYTES, requestBodyLimits } from "./body-limits";
import { checkRequestBody, isMissingJsonBody } from "./request-body";
import {
  applyComparedResume,
  loadCareerFile,
  resolveImportEvidence,
  saveExtractedResume,
  type ComparedRoleUpdate,
} from "./history";
import { listResumeAsides, replaceResumeAsides, type ResumeAside } from "./resume-asides";
import { listOccupantNotices } from "./notices";
import {
  AgencyStoreError,
  runAgency,
} from "./agency";
import {
  CommandSessionStoreError,
  createCommandSession,
  deleteCommandSession,
  listCommandSessions,
  readCommandSession,
  sendCommandTurn,
  updateCommandSession,
} from "./command-session";
import { addShifts, changeShift, listShifts, removeShift } from "./role-shifts";
import { addEvent, changeEvent, listEvents, removeEvent } from "./schedule-events";
import { ensureOccupant, readProfile, type ProfileRow } from "./occupant";
import {
  ModelConnectionError,
  listModelConnections,
  saveModelConnection,
  updateModelConnection,
  removeModelConnection,
} from "./models";
import type { WorkMapPlace } from "../core/work-map";
import { lookupGooglePlaces, reverseGooglePlace } from "./google-geocode";
import { placeRoles } from "./role-places";
import { MapSettingsError, readMapSettings, saveMapSettings } from "./map-settings";
import {
  HomeStepSetAsideError,
  readStepSetAsides,
  removeStepSetAside,
  saveStepSetAside,
} from "./home-step-set-asides";
import { HomeSettingsError, readHomeSettings, saveHomeSettings } from "./home-settings";
import { VaultKeyError } from "./vault-key";
import { prepareProfile } from "../core/profile";
import {
  ProfileError,
  completeOnboarding,
  updateFirstRun,
  evidenceIdForResume,
  loadAvatar,
  saveProfile,
  removeAvatar,
  storeAvatar,
  storeResume,
} from "./profile";
import {
  ResumeExtractError,
  extractResumeFromFile,
  type ResumeExtractDeps,
} from "./resume-extract";
import {
  CareerMemoryStoreError,
  approveCareerFactChange,
  backfillCareerMemory,
  proposeCareerFact,
  readCareerMemory,
  saveEvidence,
  removeEvidence,
  updateEvidence,
  withdrawCareerFactChange,
} from "./career-memory";
import {
  WorklogStoreError,
  approveWorklogChanges,
  captureWorklog,
  listProposedChangeSets,
  listWorklog,
  proposeWorklogChanges,
} from "./worklog";
import {
  ResumeStudioStoreError,
  createResumeRevision,
  createResumeVariant,
  listResumeVariants,
  readResumeRevision,
} from "./resume-studio";
import { renderResumeDocx, renderResumePdf } from "./resume-render";
import {
  ProjectionStoreError,
  captureAccessRequest,
  createProjection,
  createProjectionGrant,
  listProjectionGrants,
  removeProjection,
  revokeProjectionGrant,
  listProjections,
  previewWorkMapProjection,
  publishProjection,
  createProjectionWithPhotos,
  readRelayStatus,
  recordProjectionEvent,
  resolveOpportunityAccess,
  resolvePublishedProjection,
  revokeProjection,
  type ProjectionRelay,
} from "./projections";
import {
  CareerManagementStoreError,
  approveExternalAction,
  createApplication,
  createContact,
  removeContact,
  updateContact,
  deleteApplication,
  deleteOpportunity,
  createInterview,
  createOffer,
  createOpportunity,
  createPlan,
  createTask,
  cancelExternalAction,
  removeInterview,
  removeOffer,
  updateInterview,
  updateOffer,
  updateOpportunity,
  removePlan,
  updatePlan,
  updateTask,
  removeTask,
  promoteOpportunityToNetwork,
  proposeExternalAction,
  readCareerManagement,
  transitionOwnedApplication,
  type ExternalActionAdapter,
} from "./career-management";
import { careerRecordForJudgment, judgeListings } from "./fit-judgment";
import { searchJobListings } from "./job-search";
import {
  beginGmailSignIn,
  connectNangoGmail,
  disconnectGmail,
  draftGmail,
  GmailStoreError,
  readGmail,
  readGmailAccount,
  readGmailNangoLink,
  searchGmail,
  setGmailEnabled,
} from "./gmail";
import {
  IntegrationCatalogError,
  listIntegrationCatalog,
  loadPluginCatalog,
  readIntegrationNangoLink,
  removeIntegrationCatalog,
  saveIntegrationCatalog,
  saveNangoIntegration,
  setIntegrationEnabled,
} from "./integration-catalog";
import { matchNangoIntegration } from "../core/nango";
import { signInOffered, type ThirdPartyPlugin } from "../core/plugins";
import {
  createNangoConnectLink,
  deleteNangoConnection,
  findNangoConnection,
  loadNangoIntegrations,
  nangoRuntime,
  NangoRequestError,
} from "./nango";
import {
  JobSourceSettingsStoreError,
  readJobSourceSettings,
  saveJobSourceSettings,
} from "./job-sources";
import {
  LifeAnchorStoreError,
  createLifeAnchor,
  deleteLifeAnchor,
  listLifeAnchors,
  updateLifeAnchor,
} from "./life-anchors";
import {
  ConversationStoreError,
  commitSuggestedReply,
  listContactMessages,
  listProposedReplies,
  receiveInboundMessage,
  sendOccupantMessage,
} from "./conversation";
import {
  DocumentStoreError,
  listDocuments,
  loadDocument,
  removeDocument,
  storeDocument,
  updateDocument,
} from "./documents";
import {
  PortabilityError,
  createPortableArchive,
  restorePortableArchive,
} from "./portability";
import { lockBackup, openBackup } from "./backup-lock";
import {
  IntegrationStoreError,
  listIntegrations,
  removeIntegration,
  saveIntegration,
  updateIntegration,
} from "./integrations";
import {
  ResidenceStoreError,
  adoptProfileHome,
  createResidence,
  deleteResidence,
  listResidences,
  placeUnpinnedResidences,
  syncOpenResidence,
  updateResidence,
} from "./residences";
import {
  WorkMapStoreError,
  addWorkMapLocation,
  addWorkMapMedia,
  addWorkMapPhoto,
  createWorkMapRole,
  lookupNominatimPlaces,
  reverseNominatimPlace,
  loadWorkMapMediaFile,
  readWorkMap,
  readWorkMapSettings,
  readWorkMapSettingsUpdatedAt,
  removeWorkMapLocation,
  removeWorkMapRole,
  removeWorkMapMedia,
  setWorkMapMediaPublic,
  saveWorkMapCanvasBoards,
  saveSharedCanvas,
  saveCanvasAction,
  saveWorkMapDetails,
  saveShiftTypes,
  saveWorkSetup,
  saveGear,
  saveRoleGlance,
  saveRoleLinks,
  saveReflection,
  undoRoleEdit,
  savePayAndBenefits,
  listPayJobs,
  saveWorkMapSettings,
  updateWorkMapLocation,
  updateWorkMapRole,
  renameCareerGroup,
  renameOrganization,
  confirmRoleCurrent,
  updateRoleAchievement,
  addLinkedEvidence,
  lookupLinkedPage,
  removeLinkedEvidence,
  updateLinkedEvidence,
} from "./work-map";
import { addPaySchedule, changePaySchedule, listPaySchedules, removePaySchedule } from "./pay-schedules";
import { addPaydayChange, changePaydayChange, listPaydayChanges, removePaydayChange } from "./payday-changes";
import {
  fetchPublicFrameHeaders,
  fetchPublicPage,
  PageCaptureError,
  type FrameHeaderFetch,
  type PageFetch,
} from "./page-capture";

export type AppOptions = {
  /** Reads a request link someone sent, to answer it from here; defaults to fetch. */
  askFetch?: typeof fetch;
  uploadsDir?: string;
  extract?: ResumeExtractDeps;
  relay?: ProjectionRelay;
  externalActions?: ExternalActionAdapter;
  complete?: CompleteFn;
  places?: {
    lookup?: (query: string) => Promise<{
      label: string;
      address: string;
      latitude: number;
      longitude: number;
    } | null>;
  };
  localScanPorts?: number[];
  localScanConnect?: (port: number, signal?: AbortSignal) => Promise<boolean>;
  relayPublicOrigin?: string | null;
  /** Where requests to anyone are shared and answered. */
  requestRelay?: RequestRelay;
  pages?: { fetch?: PageFetch };
  frameHeaders?: FrameHeaderFetch;
};

type PlaceSearch = {
  places: WorkMapPlace[];
  source: "google" | "openstreetmap";
  googleLookup: "ok" | "unavailable" | "unused";
};

export function createApp(db: DatabaseSync, options: AppOptions = {}): Hono {
  const uploadsDir = options.uploadsDir ?? "data/uploads";
  const extractDeps = options.extract ?? {};
  const relay = options.relay;
  const externalActions = options.externalActions;
  const complete = options.complete;
  const fetchPage = options.pages?.fetch ?? fetchPublicPage;
  const readFrameHeaders = options.frameHeaders ?? fetchPublicFrameHeaders;
  async function fallbackPlaces(query: string, strict = false) {
    if (options.places?.lookup) {
      const found = await options.places.lookup(query);
      return found ? [found] : [];
    }
    return lookupNominatimPlaces(query, strict);
  }
  async function fallbackReverse(latitude: number, longitude: number) {
    if (options.places?.lookup) return [];
    const found = await reverseNominatimPlace(latitude, longitude);
    return found ? [found] : [];
  }
  async function searchPlaces(occupantId: string, query: string, strict = false) {
    return resolvePlaces(
      occupantId,
      () => lookupGooglePlaces(query, readMapSettings(db, occupantId).googleMapsApiKey),
      () => fallbackPlaces(query, strict),
    );
  }
  async function reversePlaces(occupantId: string, latitude: number, longitude: number) {
    return resolvePlaces(
      occupantId,
      () =>
        reverseGooglePlace(
          latitude,
          longitude,
          readMapSettings(db, occupantId).googleMapsApiKey,
        ),
      () => fallbackReverse(latitude, longitude),
    );
  }
  async function resolvePlaces(
    occupantId: string,
    google: () => Promise<{ places: WorkMapPlace[]; denied: boolean }>,
    fallback: () => Promise<WorkMapPlace[]>,
  ): Promise<PlaceSearch> {
    const settings = readMapSettings(db, occupantId);
    const googleOn = settings.provider === "google" && Boolean(settings.googleMapsApiKey);
    if (googleOn) {
      try {
        const read = await google();
        if (read.places.length > 0) {
          return { places: read.places, source: "google", googleLookup: "ok" };
        }
        if (read.denied) {
          return {
            places: await fallback(),
            source: "openstreetmap",
            googleLookup: "unavailable",
          };
        }
        const places = await fallback();
        return {
          places,
          source: places.length > 0 ? "openstreetmap" : "google",
          googleLookup: "ok",
        };
      } catch {
        return {
          places: await fallback(),
          source: "openstreetmap",
          googleLookup: "unavailable",
        };
      }
    }
    return {
      places: await fallback(),
      source: "openstreetmap",
      googleLookup: "unused",
    };
  }
  /** One place for a bulk lookup; a refused or failed request throws, so the role can be tried again. */
  async function lookupPlace(occupantId: string, query: string) {
    const found = await searchPlaces(occupantId, query, true);
    return found.places[0] ?? null;
  }
  const app = new Hono();

  app.use("*", localGuard());
  app.use("/api/*", requestBodyLimits());
  app.use("/api/*", checkRequestBody());

  app.onError((err, c) => {
    if (isMissingJsonBody(err, c)) {
      return c.json({ error: "invalid-body" }, 400);
    }
    if (err instanceof VaultKeyError) {
      return c.json(
        {
          error:
            "The system keychain is unavailable, so that secret cannot be used.",
        },
        503,
      );
    }
    return c.text("Internal Server Error", 500);
  });

  app.get("/api/health", (c) =>
    c.json({ ok: true, product: PRODUCT.name, db: pingDatabase(db) }),
  );

  app.get("/api/sites/frame", async (c) => {
    const url = c.req.query("url") ?? "";
    if (!isFrameTarget(url)) return c.json({ error: "url-invalid" }, 400);
    try {
      const headers = await readFrameHeaders(url);
      return c.json({ frameable: pageAllowsFrame(headers) });
    } catch (error) {
      if (error instanceof PageCaptureError && error.code === "page-blocked") {
        return c.json({ error: "url-invalid" }, 400);
      }
      return c.json({ frameable: true });
    }
  });

  app.get("/api/me", (c) => {
    const occupant = ensureOccupant(db);
    const profile = readProfile(db, occupant.id);
    return c.json({ occupant, profile });
  });

  app.get("/api/notices", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ notices: listOccupantNotices(db, occupant.id) });
  });

  app.post("/api/agency/runs", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const result = await runAgency(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
        complete,
        c.req.raw.signal,
      );
      return c.json(result, 201);
    } catch (error) {
      if (error instanceof AgencyStoreError) {
        const status =
          error.code === "remote-model-grant-required" ||
          error.code === "grant-expired"
            ? 403
            : error.code === "entry-missing" ||
                error.code === "contact-missing"
              ? 404
              : error.code === "model-failed"
                ? 502
                : error.code === "model-busy"
                  ? 409
                  : 400;
        return c.json({ error: error.code }, status);
      }
      throw error;
    }
  });

  app.get("/api/command/sessions", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ sessions: listCommandSessions(db, occupant.id) });
  });

  app.post("/api/command/sessions", (c) => {
    const occupant = ensureOccupant(db);
    return c.json(
      { session: createCommandSession(db, occupant.id), messages: [] },
      201,
    );
  });

  app.get("/api/command/sessions/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json(readCommandSession(db, occupant.id, c.req.param("id")));
    } catch (error) {
      if (error instanceof CommandSessionStoreError) {
        return c.json(
          { error: error.code },
          error.code === "session-missing" ? 404 : 400,
        );
      }
      throw error;
    }
  });

  app.patch("/api/command/sessions/:id", async (c) => {
    const occupant = ensureOccupant(db);
    let input: unknown;
    try {
      input = await c.req.json();
    } catch {
      return c.json({ error: "invalid-body" }, 400);
    }
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return c.json({ error: "invalid-body" }, 400);
    }
    try {
      return c.json({
        session: updateCommandSession(
          db,
          occupant.id,
          c.req.param("id"),
          (input as Record<string, unknown>).title,
        ),
      });
    } catch (error) {
      if (error instanceof CommandSessionStoreError) {
        return c.json(
          { error: error.code },
          error.code === "session-missing" ? 404 : 400,
        );
      }
      throw error;
    }
  });

  app.delete("/api/command/sessions/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      deleteCommandSession(db, occupant.id, c.req.param("id"));
      return c.body(null, 204);
    } catch (error) {
      if (error instanceof CommandSessionStoreError) {
        return c.json(
          { error: error.code },
          error.code === "session-missing" ? 404 : 400,
        );
      }
      throw error;
    }
  });

  app.post("/api/command/sessions/:id/messages", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const result = await sendCommandTurn(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
        complete,
        c.req.raw.signal,
      );
      return c.json(result, 201);
    } catch (error) {
      if (error instanceof CommandSessionStoreError) {
        return c.json(
          { error: error.code },
          error.code === "session-missing" ? 404 : 400,
        );
      }
      if (error instanceof AgencyStoreError) {
        const status =
          error.code === "remote-model-grant-required" ||
          error.code === "grant-expired"
            ? 403
            : error.code === "model-failed"
              ? 502
              : error.code === "model-busy"
                ? 409
                : 400;
        return c.json({ error: error.code }, status);
      }
      throw error;
    }
  });

  app.put("/api/profile", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json()) as Record<string, unknown>;
    try {
      const previous = readProfile(db, occupant.id);
      const profile = saveProfile(
        db,
        occupant.id,
        body,
        await locateProfileAddress(previous, body, (query) =>
          lookupPlace(occupant.id, query),
        ),
      );
      syncOpenResidence(db, occupant.id, profile);
      return c.json({ occupant, profile });
    } catch (err) {
      if (err instanceof ProfileError) {
        const messages: Record<string, string> = {
          "name-required": "A name is required.",
          "url-invalid": "Use an http(s) URL for LinkedIn, GitHub, or portfolio.",
        };
        return c.json({ error: messages[err.code] ?? "Could not save." }, 400);
      }
      throw err;
    }
  });

  app.post("/api/profile/avatar", async (c) => {
    const occupant = ensureOccupant(db);
    const form = await c.req.formData();
    const file = form.get("avatar");
    if (!(file instanceof File)) {
      return c.json({ error: "A photo file is required." }, 400);
    }
    try {
      const profile = storeAvatar(db, occupant.id, uploadsDir, {
        type: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
      return c.json({ occupant, profile }, 201);
    } catch (err) {
      if (err instanceof ProfileError) {
        const messages: Record<string, string> = {
          "avatar-type": "Use a jpeg, png, webp, or gif photo.",
          "avatar-empty": "That photo file is empty.",
          "avatar-too-large": "That photo is too large (5 MB max).",
        };
        return c.json({ error: messages[err.code] ?? "Could not save." }, 400);
      }
      throw err;
    }
  });

  app.delete("/api/profile/avatar", (c) => {
    const occupant = ensureOccupant(db);
    try {
      const profile = removeAvatar(db, occupant.id, uploadsDir);
      return c.json({ occupant, profile });
    } catch (error) {
      if (error instanceof ProfileError) return c.json({ error: error.code }, 500);
      throw error;
    }
  });

  app.get("/api/profile/avatar", (c) => {
    const occupant = ensureOccupant(db);
    const avatar = loadAvatar(db, occupant.id, uploadsDir);
    if (!avatar) return c.json({ error: "No photo yet." }, 404);
    return c.body(Buffer.from(avatar.bytes), 200, {
      "content-type": avatar.type,
    });
  });

  app.put("/api/first-run", async (c) => {
    const occupant = ensureOccupant(db);
    const parsed = parseFirstRunUpdate(await c.req.json().catch(() => null));
    if (!parsed.ok) return c.json({ error: "Could not read that first-run update." }, 400);
    const profile = updateFirstRun(db, occupant.id, parsed.update);
    return c.json({ occupant, profile });
  });

  app.post("/api/onboarding/complete", (c) => {
    const occupant = ensureOccupant(db);
    try {
      const profile = completeOnboarding(db, occupant.id);
      return c.json({ occupant, profile });
    } catch (err) {
      if (err instanceof ProfileError && err.code === "name-required") {
        return c.json({ error: "A name is required." }, 400);
      }
      throw err;
    }
  });

  app.get("/api/models", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ connections: listModelConnections(db, occupant.id) });
  });

  app.get("/api/models/probe", async (c) => {
    const from = c.req.query("from");
    const to = c.req.query("to");
    let ports = options.localScanPorts;
    if (from !== undefined || to !== undefined) {
      const prepared = preparePortRange(from, to);
      if (!prepared.ok) {
        const error =
          prepared.error === "range-backwards"
            ? "The first port comes before the second."
            : "Use a port from 1 to 65535.";
        return c.json({ error }, 400);
      }
      ports = localScanPorts(prepared.from, prepared.to);
    }
    const hits = await scanLocalModels({
      ports,
      connect: options.localScanConnect,
      signal: c.req.raw.signal,
    });
    return c.json({ hits });
  });

  app.post("/api/models/discover", async (c) => {
    const body = (await c.req.json()) as { baseUrl?: unknown; apiKey?: unknown };
    const baseUrl = normalizeBaseUrl(body.baseUrl);
    if (!baseUrl || !isHttpUrl(baseUrl)) {
      return c.json({ error: "A valid http(s) URL is required." }, 400);
    }
    const apiKey =
      typeof body.apiKey === "string" && body.apiKey.trim()
        ? body.apiKey.trim()
        : null;
    const result = await listOpenAiCompatModels({ baseUrl, apiKey });
    if (!result.ok) {
      return c.json({ error: result.error }, 422);
    }
    return c.json({ models: result.models });
  });

  // Sends a tiny prompt, so a model that is listed but can't answer (not
  // loaded, out of memory, wrong key) is caught before a resume is sent to it.
  app.post("/api/models/test", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: "invalid-body" }, 400);
    }
    const baseUrl = normalizeBaseUrl(body.baseUrl);
    const model = typeof body.model === "string" ? body.model.trim() : "";
    if (!baseUrl || !isHttpUrl(baseUrl) || !model) {
      return c.json({ error: "Choose a model and its address first." }, 400);
    }
    const apiKey = typeof body.apiKey === "string" && body.apiKey.trim() ? body.apiKey.trim() : null;
    const complete = extractDeps.complete ?? completeOpenAiChat;
    try {
      await complete({
        baseUrl,
        apiKey,
        model,
        messages: [{ role: "user", content: "Reply with the word OK." }],
        jsonObject: false,
        // A large local model can take a while to load the first time.
        signal: AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(MODEL_TEST_TIMEOUT_MS)]),
      });
      return c.json({ ok: true });
    } catch (err) {
      const failure = describeModelFailure(
        err instanceof Error && err.name === "TimeoutError" ? "timeout" : err,
      );
      return c.json(
        { error: failure.message, failure: failure.kind, detail: err instanceof Error ? err.message : "" },
        502,
      );
    }
  });

  app.post("/api/models", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json()) as Record<string, unknown>;
    try {
      const connection = saveModelConnection(db, occupant.id, body);
      return c.json({ connection }, 201);
    } catch (err) {
      if (err instanceof ModelConnectionError) {
        const messages: Record<string, string> = {
          "hosting-required": "Choose local or cloud.",
          "url-required": "A base URL is required.",
          "url-invalid": "That does not look like an http(s) URL.",
          "key-required": "A cloud connection needs an API key.",
        };
        return c.json({ error: messages[err.code] ?? "Could not save." }, 400);
      }
      throw err;
    }
  });

  const modelConnectionMessages: Record<string, string> = {
    "hosting-required": "Choose local or cloud.",
    "url-required": "A base URL is required.",
    "url-invalid": "That does not look like an http(s) URL.",
    "key-required": "A cloud connection needs an API key.",
    "not-found": "That connection is no longer saved.",
  };

  app.put("/api/models/:id", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json()) as Record<string, unknown>;
    try {
      const connection = updateModelConnection(db, occupant.id, c.req.param("id"), body);
      return c.json({ connection });
    } catch (err) {
      if (err instanceof ModelConnectionError) {
        return c.json(
          { error: modelConnectionMessages[err.code] ?? "Could not save." },
          err.code === "not-found" ? 404 : 400,
        );
      }
      throw err;
    }
  });

  app.delete("/api/models/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeModelConnection(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (err) {
      if (err instanceof ModelConnectionError) {
        return c.json({ error: modelConnectionMessages[err.code] }, 404);
      }
      throw err;
    }
  });

  app.get("/api/maps/lookup-status", async (c) => {
    const occupant = ensureOccupant(db);
    const settings = readMapSettings(db, occupant.id);
    if (settings.provider !== "google" || !settings.googleMapsApiKey) {
      return c.json({ googleLookup: "unused" });
    }
    try {
      const read = await lookupGooglePlaces(
        "1600 Amphitheatre Parkway, Mountain View, CA",
        settings.googleMapsApiKey,
      );
      return c.json({ googleLookup: read.denied ? "unavailable" : "ok" });
    } catch {
      return c.json({ googleLookup: "unavailable" });
    }
  });

  app.get("/api/maps", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ settings: readMapSettings(db, occupant.id) });
  });

  app.put("/api/maps", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json()) as Record<string, unknown>;
    try {
      const settings = saveMapSettings(db, occupant.id, body);
      return c.json({ settings });
    } catch (err) {
      if (err instanceof MapSettingsError) {
        const messages: Record<string, string> = {
          "provider-invalid": "Choose OpenStreetMap or Google Maps.",
          "key-required": "Google Maps needs your API key.",
          "theme-invalid": "Choose a map theme.",
          "icon-invalid": "Choose a short mark for each kind.",
        };
        return c.json({ error: messages[err.code] ?? "Could not save." }, 400);
      }
      throw err;
    }
  });

  app.get("/api/home-settings", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ settings: readHomeSettings(db, occupant.id) });
  });

  app.put("/api/home-settings", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json()) as Record<string, unknown>;
    try {
      const settings = saveHomeSettings(db, occupant.id, body);
      return c.json({ settings });
    } catch (err) {
      if (err instanceof HomeSettingsError) {
        const messages: Record<string, string> = {
          "rest-minimum-invalid": "Choose whole hours from 0 to 24.",
          "time-format-invalid": "Choose 24-hour or 12-hour.",
        };
        return c.json({ error: messages[err.code] ?? "Could not save." }, 400);
      }
      throw err;
    }
  });

  app.get("/api/home-step-set-asides", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ setAsides: readStepSetAsides(db, occupant.id) });
  });

  app.put("/api/home-step-set-asides/:kind", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    try {
      const setAside = saveStepSetAside(db, occupant.id, c.req.param("kind"), body.until);
      return c.json({ setAside });
    } catch (err) {
      if (err instanceof HomeStepSetAsideError) return c.json({ error: "Choose a step and a date." }, 400);
      throw err;
    }
  });

  app.delete("/api/home-step-set-asides/:kind", (c) => {
    const occupant = ensureOccupant(db);
    removeStepSetAside(db, occupant.id, c.req.param("kind"));
    return c.json({ ok: true });
  });

  app.post("/api/resumes", async (c) => {
    const occupant = ensureOccupant(db);
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return c.json({ error: "A resume file is required." }, 400);
    }
    if (file.size > UPLOAD_MAX_BYTES) {
      return c.json({ error: "That resume is too large (25 MB max)." }, 413);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const resume = storeResume(db, occupant.id, uploadsDir, {
      name: file.name,
      bytes,
    });
    return c.json({ resume }, 201);
  });

  app.post("/api/resumes/extract", async (c) => {
    const occupant = ensureOccupant(db);
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return c.json({ error: "A resume file is required." }, 400);
    }
    if (file.size > UPLOAD_MAX_BYTES) {
      return c.json({ error: "That resume is too large (25 MB max)." }, 413);
    }
    try {
      const result = await extractResumeFromFile(
        db,
        occupant.id,
        {
          name: file.name,
          type: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
        },
        extractDeps,
        c.req.raw.signal,
      );
      return c.json(result);
    } catch (err) {
      if (err instanceof ResumeExtractError) {
        return c.json(
          err.failure ? { error: err.message, failure: err.failure, detail: err.detail } : { error: err.message },
          err.status,
        );
      }
      throw err;
    }
  });

  app.get("/api/history", (c) => {
    const occupant = ensureOccupant(db);
    return c.json(loadCareerFile(db, occupant.id));
  });

  app.get("/api/resume-asides", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ asides: listResumeAsides(db, occupant.id) });
  });

  app.put("/api/resume-asides", async (c) => {
    const occupant = ensureOccupant(db);
    const body: unknown = await c.req.json();
    const asides = parseResumeAsides(body);
    if (!asides) return c.json({ error: "Could not read those roles." }, 400);
    return c.json({ asides: replaceResumeAsides(db, occupant.id, asides) });
  });

  app.post("/api/resumes/apply", async (c) => {
    const occupant = ensureOccupant(db);
    const body: unknown = await c.req.json();
    const parsed = parseResumeApply(body);
    if (!parsed) return c.json({ error: "Could not read that resume." }, 400);
    const evidenceId = evidenceIdForResume(db, occupant.id, parsed.resumeId);
    if (!evidenceId) return c.json({ error: "Could not find that resume." }, 400);
    const result = await applyComparedResume(db, occupant.id, {
      evidenceId,
      updates: parsed.updates,
      created: parsed.created,
      asides: parsed.asides,
    });
    return c.json({ ok: true, ...result }, 201);
  });

  app.post("/api/history", async (c) => {
    const occupant = ensureOccupant(db);
    const body: unknown = await c.req.json();
    const extracted = parseExtractedResume(body);
    const resumeLink = parseHistoryResumeId(body);
    const evidenceParse = parseHistoryEvidence(body);
    const roleIds = extracted
      ? parseHistoryRoleIds(body, {
          experience: extracted.experience.length,
          education: extracted.education.length,
        })
      : { ok: false as const };
    if (!extracted || !resumeLink.ok || !evidenceParse.ok || !roleIds.ok) {
      return c.json({ error: "Could not read that extract." }, 400);
    }
    if (evidenceParse.links && !evidenceLinksFit(extracted, evidenceParse.links)) {
      return c.json({ error: "Could not read that extract." }, 400);
    }
    let evidenceId: string | null = null;
    if (resumeLink.resumeId) {
      evidenceId = evidenceIdForResume(db, occupant.id, resumeLink.resumeId);
      if (!evidenceId) {
        return c.json({ error: "Could not find that resume." }, 400);
      }
    }
    const imports = evidenceParse.links
      ? resolveImportEvidence(db, occupant.id, evidenceParse.links)
      : null;
    if (evidenceParse.links && !imports) {
      return c.json({ error: "Could not find that resume." }, 400);
    }
    const saved = await saveExtractedResume(
      db,
      occupant.id,
      extracted,
      evidenceId,
      imports,
      { experience: roleIds.experience, education: roleIds.education },
    );
    return c.json({ ok: true, ...saved }, 201);
  });

  app.get("/api/memory", (c) => {
    const occupant = ensureOccupant(db);
    backfillCareerMemory(db, occupant.id);
    return c.json(readCareerMemory(db, occupant.id));
  });

  app.post("/api/memory/evidence", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const evidence = saveEvidence(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ evidence }, 201);
    } catch (error) {
      if (error instanceof CareerMemoryStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/memory/proposals", async (c) => {
    const occupant = ensureOccupant(db);
    const changeSet = await proposeCareerFact(
      db,
      occupant.id,
      (await c.req.json()) as Record<string, unknown>,
    );
    return c.json({ changeSet }, 201);
  });

  app.post("/api/memory/proposals/:id/approve", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const result = await approveCareerFactChange(
        db,
        occupant.id,
        c.req.param("id"),
      );
      return c.json(result);
    } catch (error) {
      if (error instanceof CareerMemoryStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.get("/api/worklog", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({
      entries: listWorklog(db, occupant.id),
      proposals: listProposedChangeSets(db, occupant.id),
    });
  });

  app.post("/api/worklog", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const entry = captureWorklog(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ entry }, 201);
    } catch (error) {
      if (error instanceof WorklogStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/worklog/:id/proposals", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const changeSets = await proposeWorklogChanges(
        db,
        occupant.id,
        c.req.param("id"),
      );
      return c.json({ changeSets }, 201);
    } catch (error) {
      if (error instanceof WorklogStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.post("/api/worklog/proposals/approve", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json()) as { changeSetIds?: unknown };
    const ids = Array.isArray(body.changeSetIds)
      ? body.changeSetIds.filter(
          (item): item is string => typeof item === "string",
        )
      : [];
    const results = await approveWorklogChanges(db, occupant.id, ids);
    return c.json({ results });
  });

  app.get("/api/resume-studio", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ variants: listResumeVariants(db, occupant.id) });
  });

  app.post("/api/resume-studio", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const variant = createResumeVariant(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ variant }, 201);
    } catch (error) {
      if (error instanceof ResumeStudioStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/resume-studio/:id/revisions", (c) => {
    const occupant = ensureOccupant(db);
    try {
      const revision = createResumeRevision(
        db,
        occupant.id,
        c.req.param("id"),
      );
      return c.json({ revision }, 201);
    } catch (error) {
      if (error instanceof ResumeStudioStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.get("/api/resume-studio/revisions/:id/export/:format", async (c) => {
    const occupant = ensureOccupant(db);
    const revision = readResumeRevision(db, occupant.id, c.req.param("id"));
    if (!revision) return c.json({ error: "Revision not found." }, 404);
    const format = c.req.param("format");
    if (format !== "pdf" && format !== "docx") {
      return c.json({ error: "Choose pdf or docx." }, 400);
    }
    const bytes =
      format === "pdf"
        ? await renderResumePdf(revision)
        : await renderResumeDocx(revision);
    return c.body(Buffer.from(bytes), 200, {
      "content-type":
        format === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="resume-${revision.revisionNumber}.${format}"`,
    });
  });

  app.get("/api/projections", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ projections: listProjections(db, occupant.id) });
  });

  app.get("/api/work-map", async (c) => {
    const occupant = ensureOccupant(db);
    await ensureProfileLocation(db, occupant.id, (query) =>
      lookupPlace(occupant.id, query),
    );
    adoptProfileHome(db, occupant.id);
    await placeUnpinnedResidences(db, occupant.id, (query) =>
      lookupPlace(occupant.id, query),
    );
    return c.json({
      ...readWorkMap(db, occupant.id),
      residences: listResidences(db, occupant.id),
      relayOrigin: options.relayPublicOrigin ?? null,
    });
  });

  app.post("/api/residences", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const residence = createResidence(
        db,
        occupant.id,
        await withResidenceCoordinates(
          (await c.req.json()) as Record<string, unknown>,
          (query) => lookupPlace(occupant.id, query),
        ),
      );
      return c.json({ residence }, 201);
    } catch (error) {
      if (error instanceof ResidenceStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.put("/api/residences/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const residence = updateResidence(
        db,
        occupant.id,
        c.req.param("id"),
        await withResidenceCoordinates(
          (await c.req.json()) as Record<string, unknown>,
          (query) => lookupPlace(occupant.id, query),
        ),
      );
      return c.json({ residence });
    } catch (error) {
      if (error instanceof ResidenceStoreError) {
        return c.json({ error: error.code }, error.code === "residence-missing" ? 404 : 400);
      }
      throw error;
    }
  });

  app.delete("/api/residences/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      deleteResidence(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof ResidenceStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.get("/api/work-map/places", async (c) => {
    const occupant = ensureOccupant(db);
    const query = c.req.query("q")?.trim() ?? "";
    const lat = c.req.query("lat");
    const lng = c.req.query("lng");
    let found: PlaceSearch;
    if (query) {
      found = await searchPlaces(occupant.id, query);
    } else if (lat && lng) {
      const latitude = Number(lat);
      const longitude = Number(lng);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return c.json({ error: "query-required" }, 400);
      }
      found = await reversePlaces(occupant.id, latitude, longitude);
    } else {
      return c.json({ error: "query-required" }, 400);
    }
    if (found.places.length === 0) {
      return c.json({ error: "place-missing", place: null, ...found }, 404);
    }
    return c.json({ place: found.places[0], ...found });
  });

  // Puts roles that have a written place and no pin on the map.
  app.post("/api/work-map/place-roles", async (c) => {
    const occupant = ensureOccupant(db);
    return c.json(
      await placeRoles(
        db,
        occupant.id,
        (query) => lookupPlace(occupant.id, query),
        options.places?.lookup ? async () => {} : undefined,
      ),
    );
  });

  app.post("/api/work-map/roles", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const role = await createWorkMapRole(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ role }, 201);
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.get("/api/work-map/distinct-pairs", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ pairs: listDistinctPairs(db, occupant.id) });
  });

  app.post("/api/work-map/distinct-pairs", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const pair = markDistinctPair(db, occupant.id, await c.req.json());
      return c.json({ pair }, 201);
    } catch (error) {
      if (error instanceof DistinctPairError) {
        return c.json({ error: error.code }, error.code === "role-missing" ? 404 : 400);
      }
      throw error;
    }
  });

  app.delete("/api/work-map/distinct-pairs/:firstId/:secondId", (c) => {
    const occupant = ensureOccupant(db);
    try {
      unmarkDistinctPair(db, occupant.id, {
        firstId: c.req.param("firstId"),
        secondId: c.req.param("secondId"),
      });
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof DistinctPairError) return c.json({ error: error.code }, 400);
      throw error;
    }
  });

  app.delete("/api/work-map/roles/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeWorkMapRole(db, occupant.id, c.req.param("id"), uploadsDir, { removeEvents: c.req.query("events") === "remove" });
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, error.code === "role-missing" ? 404 : 400);
      }
      throw error;
    }
  });

  app.put("/api/work-map/roles/:id/current-confirmed", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const body = (await c.req.json().catch(() => ({}))) as { date?: unknown; seenRevision?: unknown };
      const role = confirmRoleCurrent(
        db,
        occupant.id,
        c.req.param("id"),
        typeof body.date === "string" ? body.date : "",
        typeof body.seenRevision === "number" ? body.seenRevision : undefined,
      );
      return c.json({ role });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        const status = error.code === "role-missing" ? 404 : error.code === "role-changed" ? 409 : 400;
        return c.json({ error: error.code }, status);
      }
      throw error;
    }
  });

  app.delete("/api/work-map/roles/:id/current-confirmed", (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json({ role: confirmRoleCurrent(db, occupant.id, c.req.param("id"), null) });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, error.code === "role-missing" ? 404 : 400);
      }
      throw error;
    }
  });

  app.put("/api/work-map/roles/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const role = await updateWorkMapRole(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ role });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  for (const [path, rename] of [
    ["/api/work-map/groups/rename", renameCareerGroup],
    ["/api/work-map/organizations/rename", renameOrganization],
  ] as const) {
    app.post(path, async (c) => {
      const occupant = ensureOccupant(db);
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      try {
        return c.json({ roles: await rename(db, occupant.id, body.from, body.to) });
      } catch (error) {
        if (error instanceof WorkMapStoreError) {
          return c.json({ error: error.code }, error.code === "not-found" ? 404 : 400);
        }
        throw error;
      }
    });
  }

  app.put("/api/work-map/canvas", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const saved = saveSharedCanvas(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json(saved);
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, error.code === "revision-stale" || error.code === "restored" ? 409 : 400);
      }
      throw error;
    }
  });

  app.post("/api/work-map/canvas/actions", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const result = saveCanvasAction(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      if (!result.ok) {
        const status = result.error === "revision-stale" ? 409 : result.error === "role-missing" ? 404 : 400;
        return c.json({ error: result.error, revision: result.revision }, status);
      }
      return c.json({ board: result.board, boards: result.boards, revision: result.revision });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json(
          { error: error.code },
          error.code === "revision-stale" || error.code === "restored" ? 409 : error.code === "role-missing" ? 404 : 400,
        );
      }
      throw error;
    }
  });

  app.put("/api/work-map/roles/:id/canvas", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const saved = saveWorkMapCanvasBoards(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json(saved);
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, error.code === "revision-stale" ? 409 : error.code === "role-missing" ? 404 : 400);
      }
      throw error;
    }
  });

  // The month one achievement happened, so it lands in the right year of the role's history.
  app.put("/api/work-map/roles/:id/achievements/:achievementId", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const achievement = updateRoleAchievement(
        db,
        occupant.id,
        c.req.param("id"),
        c.req.param("achievementId"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ achievement });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json(
          { error: error.code },
          error.code === "role-missing" || error.code === "achievement-missing" ? 404 : 400,
        );
      }
      throw error;
    }
  });

  app.put("/api/work-map/roles/:id/details", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const details = saveWorkMapDetails(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ details });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  // A role's work setup: schedule, shifts, team, and growth, saved together.
  app.put("/api/work-map/roles/:id/work-setup", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const saved = saveWorkSetup(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json().catch(() => ({}))) as Record<string, unknown>,
      );
      if (!saved.ok) return c.json({ error: saved.error }, 400);
      return c.json({ details: saved.details });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  // A job's shift types, from the shift form: only its named shifts change.
  app.put("/api/work-map/roles/:id/shift-types", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const saved = saveShiftTypes(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json().catch(() => ({}))) as Record<string, unknown>,
      );
      if (!saved.ok) return c.json({ error: saved.error }, 400);
      return c.json({ shifts: saved.shifts });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  // Pay schedules, and every job's pay, for Schedule's paydays and a job's pay periods.
  app.get("/api/pay-schedules", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ schedules: listPaySchedules(db, occupant.id), jobs: listPayJobs(db, occupant.id), changes: listPaydayChanges(db, occupant.id) });
  });

  // A payday changed on its own, for a run of paydays, or from then on; or moved to another day.
  app.get("/api/payday-changes", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ changes: listPaydayChanges(db, occupant.id) });
  });

  app.post("/api/payday-changes", async (c) => {
    const occupant = ensureOccupant(db);
    const saved = addPaydayChange(db, occupant.id, await c.req.json().catch(() => ({})));
    if (!saved.ok) return c.json({ error: saved.error }, 400);
    return c.json({ change: saved.change }, 201);
  });

  app.put("/api/payday-changes/:id", async (c) => {
    const occupant = ensureOccupant(db);
    const saved = changePaydayChange(db, occupant.id, c.req.param("id"), await c.req.json().catch(() => ({})));
    if (!saved.ok) return c.json({ error: saved.error }, saved.error === "not-found" ? 404 : 400);
    return c.json({ change: saved.change });
  });

  // Removing a change puts its paydays back as the schedule makes them.
  app.delete("/api/payday-changes/:id", (c) => {
    const occupant = ensureOccupant(db);
    if (!removePaydayChange(db, occupant.id, c.req.param("id"))) return c.json({ error: "not-found" }, 404);
    return c.json({ removed: true });
  });

  app.post("/api/pay-schedules", async (c) => {
    const occupant = ensureOccupant(db);
    const saved = addPaySchedule(db, occupant.id, await c.req.json().catch(() => ({})));
    if (!saved.ok) return c.json({ error: saved.error }, 400);
    return c.json({ schedule: saved.schedule }, 201);
  });

  app.put("/api/pay-schedules/:id", async (c) => {
    const occupant = ensureOccupant(db);
    const saved = changePaySchedule(db, occupant.id, c.req.param("id"), await c.req.json().catch(() => ({})));
    if (!saved.ok) return c.json({ error: saved.error }, saved.error === "not-found" ? 404 : 400);
    return c.json({ schedule: saved.schedule });
  });

  // Removing a schedule clears it from its jobs in the same step; they keep its frequency.
  app.delete("/api/pay-schedules/:id", (c) => {
    const occupant = ensureOccupant(db);
    const removed = removePaySchedule(db, occupant.id, c.req.param("id"));
    if (!removed.ok) return c.json({ error: removed.error }, 404);
    return c.json({ cleared: removed.cleared });
  });

  // A role's pay and benefits, saved together. Never published from here.
  app.put("/api/work-map/roles/:id/pay", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const saved = savePayAndBenefits(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json().catch(() => ({}))) as Record<string, unknown>,
      );
      if (!saved.ok) return c.json({ error: saved.error }, 400);
      return c.json({ details: saved.details });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  // Undo one change to a role, if nothing has changed the same thing since.
  app.post("/api/work-map/roles/:id/edits/:editId/undo", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const undone = await undoRoleEdit(db, occupant.id, c.req.param("id"), c.req.param("editId"));
      if (!undone.ok) return c.json({ error: undone.error }, undone.error === "edit-missing" ? 404 : 409);
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  // A role's equipment and uniform.
  app.put("/api/work-map/roles/:id/gear", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const saved = saveGear(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json().catch(() => ({}))) as Record<string, unknown>,
      );
      if (!saved.ok) return c.json({ error: saved.error }, 400);
      return c.json({ details: saved.details });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  // Whether a role's pay shows in the line under its name. Never published.
  app.put("/api/work-map/roles/:id/glance", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const saved = saveRoleGlance(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json().catch(() => ({}))) as Record<string, unknown>,
      );
      if (!saved.ok) return c.json({ error: saved.error }, 400);
      return c.json({ details: saved.details });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.put("/api/work-map/roles/:id/links", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const saved = saveRoleLinks(
        db,
        occupant.id,
        c.req.param("id"),
        // An empty body is refused (as invalid-body) rather than read as "clear every link".
        (await c.req.json()) as Record<string, unknown>,
      );
      if (!saved.ok) return c.json({ error: saved.error, field: saved.field }, 400);
      return c.json({ details: saved.details });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  // How a role looks in hindsight.
  app.put("/api/work-map/roles/:id/reflection", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const saved = saveReflection(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json().catch(() => ({}))) as Record<string, unknown>,
      );
      if (!saved.ok) return c.json({ error: saved.error }, 400);
      return c.json({ details: saved.details });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  // People worked with on a role: link someone in My Network or add someone new.
  const rolePeopleStatus = (code: RolePeopleError["code"]) =>
    code === "role-missing" || code === "contact-missing" || code === "link-missing"
      ? 404
      : code === "already-linked"
        ? 409
        : 400;
  app.post("/api/work-map/roles/:id/people", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const person = linkRolePerson(db, occupant.id, c.req.param("id"), (await c.req.json()) as Record<string, unknown>);
      return c.json({ person }, 201);
    } catch (error) {
      if (error instanceof RolePeopleError) return c.json({ error: error.code }, rolePeopleStatus(error.code));
      throw error;
    }
  });

  app.put("/api/work-map/roles/:id/people/:linkId", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const person = updateRolePersonLink(
        db,
        occupant.id,
        c.req.param("id"),
        c.req.param("linkId"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ person });
    } catch (error) {
      if (error instanceof RolePeopleError) return c.json({ error: error.code }, rolePeopleStatus(error.code));
      throw error;
    }
  });

  app.delete("/api/work-map/roles/:id/people/:linkId", (c) => {
    const occupant = ensureOccupant(db);
    try {
      unlinkRolePerson(db, occupant.id, c.req.param("id"), c.req.param("linkId"));
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof RolePeopleError) return c.json({ error: error.code }, rolePeopleStatus(error.code));
      throw error;
    }
  });

  // Documents kept with a role: upload a new file, or link one already in Documents.
  const roleDocumentStatus = (code: RoleDocumentError["code"]) =>
    code === "already-linked" ? 409 : code === "role-missing" || code === "link-missing" || code === "document-missing" ? 404 : 400;
  app.post("/api/work-map/roles/:id/documents", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      if ((c.req.header("content-type") ?? "").includes("multipart/form-data")) {
        const form = await c.req.formData();
        const file = form.get("file");
        if (!(file instanceof File)) return c.json({ error: "file-required" }, 400);
        const document = uploadRoleDocument(
          db,
          occupant.id,
          uploadsDir,
          c.req.param("id"),
          { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) },
          typeof form.get("kind") === "string" ? String(form.get("kind")) : "other",
        );
        return c.json({ document }, 201);
      }
      const body = (await c.req.json().catch(() => ({}))) as { documentId?: unknown };
      const document = linkRoleDocument(db, occupant.id, c.req.param("id"), body.documentId);
      return c.json({ document }, 201);
    } catch (error) {
      if (error instanceof RoleDocumentError) return c.json({ error: error.code }, roleDocumentStatus(error.code));
      if (error instanceof DocumentStoreError) return c.json({ error: error.code }, error.code === "file-too-large" ? 413 : 400);
      throw error;
    }
  });

  app.delete("/api/work-map/roles/:id/documents/:linkId", (c) => {
    const occupant = ensureOccupant(db);
    try {
      unlinkRoleDocument(db, occupant.id, c.req.param("id"), c.req.param("linkId"));
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof RoleDocumentError) return c.json({ error: error.code }, roleDocumentStatus(error.code));
      throw error;
    }
  });

  // A request someone sent you, answered from this Docier by pasting its link (#169).
  const askFetch = options.askFetch ?? fetch;
  const receivedAskStatus = (code: ReceivedAskError["code"]) =>
    code === "role-missing" ? 404 : code === "request-closed" ? 409 : code === "link-unreachable" ? 502 : 400;
  app.post("/api/received-asks/read", async (c) => {
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      return c.json(await readReceivedAsk(db, ensureOccupant(db).id, askFetch, body.link));
    } catch (error) {
      if (error instanceof ReceivedAskError) return c.json({ error: error.code }, receivedAskStatus(error.code));
      throw error;
    }
  });

  app.post("/api/received-asks/answer", async (c) => {
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      return c.json(await answerReceivedAsk(db, ensureOccupant(db).id, askFetch, body));
    } catch (error) {
      if (error instanceof ReceivedAskError) return c.json({ error: error.code }, receivedAskStatus(error.code));
      throw error;
    }
  });

  app.post("/api/work-map/roles/:id/locations", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const { location, added } = addWorkMapLocation(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      // A retry of a place already added gets it back, not a second copy.
      return c.json({ location }, added ? 201 : 200);
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.put("/api/work-map/roles/:id/locations/:locationId", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const location = updateWorkMapLocation(
        db,
        occupant.id,
        c.req.param("id"),
        c.req.param("locationId"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ location });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json(
          { error: error.code },
          error.code.endsWith("-missing") ? 404 : 400,
        );
      }
      throw error;
    }
  });

  app.delete("/api/work-map/roles/:id/locations/:locationId", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeWorkMapLocation(
        db,
        occupant.id,
        c.req.param("id"),
        c.req.param("locationId"),
      );
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json(
          { error: error.code },
          error.code.endsWith("-missing") ? 404 : 400,
        );
      }
      throw error;
    }
  });

  app.post("/api/work-map/roles/:id/media", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const media = addWorkMapMedia(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ media }, 201);
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/work-map/roles/:id/photos", async (c) => {
    const occupant = ensureOccupant(db);
    const form = await c.req.formData();
    const file = form.get("photo");
    if (!(file instanceof File)) {
      return c.json({ error: "A photo file is required." }, 400);
    }
    const title = form.get("title");
    try {
      const media = addWorkMapPhoto(db, occupant.id, c.req.param("id"), uploadsDir, {
        type: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
        title: typeof title === "string" ? title : undefined,
      });
      return c.json({ media }, 201);
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        const messages: Record<string, string> = {
          "photo-type": "Use a jpeg, png, webp, or gif photo.",
          "photo-too-large": "That photo is too large (5 MB max).",
          "role-missing": "That role is not on this map.",
        };
        return c.json(
          { error: messages[error.code] ?? error.code },
          error.code === "role-missing" ? 404 : 400,
        );
      }
      throw error;
    }
  });

  app.get("/api/work-map/media/:id", (c) => {
    const occupant = ensureOccupant(db);
    const file = loadWorkMapMediaFile(
      db,
      occupant.id,
      c.req.param("id"),
      uploadsDir,
    );
    if (!file) return c.json({ error: "No photo yet." }, 404);
    return c.body(Buffer.from(file.bytes), 200, {
      "content-type": file.type,
    });
  });

  app.put("/api/work-map/roles/:id/media/:mediaId", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json()) as { isPublic?: unknown };
    try {
      setWorkMapMediaPublic(
        db,
        occupant.id,
        c.req.param("id"),
        c.req.param("mediaId"),
        body.isPublic === true,
      );
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.delete("/api/work-map/roles/:id/media/:mediaId", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeWorkMapMedia(
        db,
        occupant.id,
        c.req.param("id"),
        c.req.param("mediaId"),
        uploadsDir,
      );
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.post("/api/work-map/linked-evidence/lookup", async (c) => {
    const body = (await c.req.json()) as { url?: unknown };
    try {
      const fields = await lookupLinkedPage(
        typeof body.url === "string" ? body.url.trim() : "",
        fetchPage,
      );
      return c.json({ fields });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json(
          { error: error.code },
          error.code === "page-unreachable" ? 502 : 400,
        );
      }
      throw error;
    }
  });

  app.post("/api/work-map/roles/:id/linked-evidence", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const linkedEvidence = await addLinkedEvidence(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
        fetchPage,
      );
      return c.json({ linkedEvidence }, 201);
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json(
          { error: error.code },
          error.code.endsWith("-missing") && error.code !== "pin-missing" ? 404 : 400,
        );
      }
      throw error;
    }
  });

  app.put("/api/work-map/roles/:id/linked-evidence/:linkedId", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const linkedEvidence = await updateLinkedEvidence(
        db,
        occupant.id,
        c.req.param("id"),
        c.req.param("linkedId"),
        (await c.req.json()) as Record<string, unknown>,
        fetchPage,
      );
      return c.json({ linkedEvidence });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json(
          { error: error.code },
          error.code.endsWith("-missing") && error.code !== "pin-missing" ? 404 : 400,
        );
      }
      throw error;
    }
  });

  app.delete("/api/work-map/roles/:id/linked-evidence/:linkedId", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      await removeLinkedEvidence(
        db,
        occupant.id,
        c.req.param("id"),
        c.req.param("linkedId"),
      );
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.get("/api/work-map/settings", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({
      settings: readWorkMapSettings(db, occupant.id),
      updatedAt: readWorkMapSettingsUpdatedAt(db, occupant.id),
      relayOrigin: options.relayPublicOrigin ?? null,
    });
  });

  app.put("/api/work-map/settings", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const settings = await saveWorkMapSettings(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({
        settings,
        updatedAt: readWorkMapSettingsUpdatedAt(db, occupant.id),
      });
    } catch (error) {
      if (error instanceof WorkMapStoreError) {
        return c.json(
          { error: error.code },
          error.code === "revision-stale" ? 409 : 400,
        );
      }
      throw error;
    }
  });

  app.get("/api/work-map/preview", (c) => {
    const occupant = ensureOccupant(db);
    const preview = previewWorkMapProjection(db, occupant.id);
    if (!preview.ok) return c.json({ error: preview.error }, 400);
    return c.json({
      snapshot: preview.snapshot,
      publishable: preview.publishable,
      exactLocations: preview.exactLocations,
    });
  });

  app.get("/api/work-map/relay", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ relay: readRelayStatus(db, occupant.id) });
  });

  app.post("/api/work-map/publish", async (c) => {
    const occupant = ensureOccupant(db);
    // The body is optional: the browser's prepared photos, when it sends them.
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown> | null;
    try {
      const { projection, photosLeftOut } = createProjectionWithPhotos(db, occupant.id, {
        photos: body && typeof body === "object" ? body.photos : undefined,
      });
      const publication = await publishProjection(
        db,
        occupant.id,
        projection.id,
        relay,
      );
      return c.json({ projection, publication, photosLeftOut }, 201);
    } catch (error) {
      if (
        error instanceof WorkMapStoreError ||
        error instanceof ProjectionStoreError
      ) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/projections", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const projection = createProjection(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ projection }, 201);
    } catch (error) {
      if (error instanceof ProjectionStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/projections/:id/publish", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const publication = await publishProjection(
        db,
        occupant.id,
        c.req.param("id"),
        relay,
      );
      return c.json({ publication }, 201);
    } catch (error) {
      if (error instanceof ProjectionStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/projections/:id/revoke", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      await revokeProjection(db, occupant.id, c.req.param("id"), relay);
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof ProjectionStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.get("/api/projections/:id/grants", (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json({ grants: listProjectionGrants(db, occupant.id, c.req.param("id")) });
    } catch (error) {
      if (error instanceof ProjectionStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.post("/api/projections/:id/grants/:grantId/revoke", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      await revokeProjectionGrant(
        db,
        occupant.id,
        c.req.param("id"),
        c.req.param("grantId"),
        relay,
      );
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof ProjectionStoreError) {
        return c.json({ error: error.code }, error.code === "relay-not-configured" ? 409 : 404);
      }
      if (error instanceof RelayTransportError) {
        return c.json({ error: "relay-unavailable" }, 502);
      }
      throw error;
    }
  });

  app.delete("/api/projections/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      await removeProjection(db, occupant.id, c.req.param("id"), relay);
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof ProjectionStoreError) {
        return c.json({ error: error.code }, error.code === "relay-not-configured" ? 409 : 404);
      }
      if (error instanceof RelayTransportError) {
        return c.json({ error: "relay-unavailable" }, 502);
      }
      throw error;
    }
  });

  app.post("/api/projections/:id/grants", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json()) as { expiresAt?: unknown };
    try {
      const grant = await createProjectionGrant(
        db,
        occupant.id,
        c.req.param("id"),
        typeof body.expiresAt === "string"
          ? body.expiresAt
          : new Date(Date.now() + 7 * 86_400_000).toISOString(),
        relay,
      );
      return c.json({ grant }, 201);
    } catch (error) {
      if (error instanceof ProjectionStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.get("/api/public/:slug", (c) => {
    const projection = resolvePublishedProjection(
      db,
      c.req.param("slug"),
      bearerToken(c.req.header("authorization")),
    );
    return projection
      ? c.json({ projection })
      : c.json({ error: "Publication not found or access denied." }, 404);
  });

  app.post("/api/public/:slug/requests", async (c) => {
    try {
      const request = captureAccessRequest(
        db,
        c.req.param("slug"),
        (await c.req.json()) as Record<string, unknown>,
      );
      recordActivity(db, ensureOccupant(db).id, {
        requestId: request.id,
        kind: "asked",
        message: request.message,
        occurredAt: request.createdAt,
      });
      return c.json({ request: { id: request.id } }, 201);
    } catch (error) {
      if (error instanceof ProjectionStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/public/:slug/events", async (c) => {
    const projection = resolvePublishedProjection(
      db,
      c.req.param("slug"),
      bearerToken(c.req.header("authorization")),
    );
    if (!projection) return c.json({ error: "Publication not found." }, 404);
    const body = (await c.req.json()) as {
      eventType?: unknown;
      section?: unknown;
    };
    try {
      recordProjectionEvent(
        db,
        projection.id,
        typeof body.eventType === "string" ? body.eventType : "",
        typeof body.section === "string" ? body.section : undefined,
      );
      return c.json({ ok: true }, 201);
    } catch (error) {
      if (error instanceof ProjectionStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.get("/api/career-management", (c) => {
    const occupant = ensureOccupant(db);
    return c.json(readCareerManagement(db, occupant.id));
  });

  app.get("/api/life-anchors", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ anchors: listLifeAnchors(db, occupant.id) });
  });

  app.post("/api/life-anchors", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const anchor = createLifeAnchor(
        db,
        occupant.id,
        await withResidenceCoordinates(
          (await c.req.json()) as Record<string, unknown>,
          (query) => lookupPlace(occupant.id, query),
        ),
      );
      return c.json({ anchor }, 201);
    } catch (error) {
      if (error instanceof LifeAnchorStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.patch("/api/life-anchors/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const anchor = updateLifeAnchor(
        db,
        occupant.id,
        c.req.param("id"),
        await withResidenceCoordinates(
          (await c.req.json()) as Record<string, unknown>,
          (query) => lookupPlace(occupant.id, query),
        ),
      );
      return c.json({ anchor });
    } catch (error) {
      if (error instanceof LifeAnchorStoreError) {
        const status = error.code === "anchor-missing" ? 404 : 400;
        return c.json({ error: error.code }, status);
      }
      throw error;
    }
  });

  app.delete("/api/life-anchors/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      deleteLifeAnchor(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof LifeAnchorStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.get("/api/job-sources", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ settings: readJobSourceSettings(db, occupant.id) });
  });

  app.put("/api/job-sources", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const settings = saveJobSourceSettings(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ settings });
    } catch (error) {
      if (error instanceof JobSourceSettingsStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.get("/api/job-search", async (c) => {
    const occupant = ensureOccupant(db);
    const sources = readJobSourceSettings(db, occupant.id);
    const result = await searchJobListings(
      {
        q: c.req.query("q"),
        where: c.req.query("where"),
        distance: c.req.query("distance"),
      },
      { settings: sources },
    );
    if (!result.ok) {
      return c.json(
        { error: result.error },
        result.error === "query-required" ? 400 : 502,
      );
    }
    const listings = [];
    for (const listing of result.listings) {
      if (
        listing.latitude != null ||
        listing.longitude != null ||
        !listing.location
      ) {
        listings.push(listing);
        continue;
      }
      try {
        const place = await lookupPlace(occupant.id, listing.location);
        listings.push(
          place
            ? { ...listing, latitude: place.latitude, longitude: place.longitude }
            : listing,
        );
      } catch {
        listings.push(listing);
      }
    }
    const record = careerRecordForJudgment(db, occupant.id, sources.judgment);
    return c.json({
      configured: result.configured,
      listings: judgeListings(listings, record, sources.judgment),
      total: result.total,
    });
  });

  app.post("/api/opportunities", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const opportunity = createOpportunity(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ opportunity }, 201);
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/opportunities/:id/access", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json()) as {
      decision?: unknown;
      expiresAt?: unknown;
    };
    try {
      const result = await resolveOpportunityAccess(
        db,
        occupant.id,
        c.req.param("id"),
        typeof body.decision === "string" ? body.decision : "",
        typeof body.expiresAt === "string"
          ? body.expiresAt
          : new Date(Date.now() + 7 * 86_400_000).toISOString(),
        relay,
      );
      return c.json(
        result,
        result.decision === "grant" ? 201 : 200,
      );
    } catch (error) {
      if (error instanceof ProjectionStoreError) {
        return c.json(
          { error: error.code },
          error.code === "decision-invalid" ? 400 : 404,
        );
      }
      throw error;
    }
  });

  app.post("/api/opportunities/:id/network", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json(
        promoteOpportunityToNetwork(db, occupant.id, c.req.param("id")),
      );
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        const status =
          error.code === "opportunity-missing"
            ? 404
            : error.code === "kind-invalid"
              ? 400
              : 400;
        return c.json({ error: error.code }, status);
      }
      throw error;
    }
  });

  app.post("/api/opportunities/:id/applications", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const application = createApplication(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ application }, 201);
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.put("/api/opportunities/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const opportunity = updateOpportunity(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ opportunity });
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json(
          { error: error.code },
          error.code === "opportunity-missing" ? 404 : 400,
        );
      }
      throw error;
    }
  });

  app.delete("/api/opportunities/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      deleteOpportunity(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.delete("/api/applications/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      deleteApplication(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.post("/api/applications/:id/transition", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json()) as { stage?: unknown };
    const stages: ApplicationStage[] = [
      "preparing",
      "submitted",
      "screen",
      "interview",
      "offer",
      "accepted",
      "declined",
      "withdrawn",
      "rejected",
    ];
    if (
      typeof body.stage !== "string" ||
      !stages.includes(body.stage as ApplicationStage)
    ) {
      return c.json({ error: "stage-invalid" }, 400);
    }
    try {
      const application = await transitionOwnedApplication(
        db,
        occupant.id,
        c.req.param("id"),
        body.stage as ApplicationStage,
      );
      return c.json({ application });
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/applications/:id/interviews", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const interview = createInterview(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ interview }, 201);
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/applications/:id/offers", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const offer = createOffer(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ offer }, 201);
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/contacts", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json(
        {
          contact: createContact(
            db,
            occupant.id,
            (await c.req.json()) as Record<string, unknown>,
          ),
        },
        201,
      );
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.put("/api/contacts/:id", async (c) => {
    const occupant = ensureOccupant(db);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid-body" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return c.json({ error: "invalid-body" }, 400);
    }
    try {
      return c.json({
        contact: updateContact(
          db,
          occupant.id,
          c.req.param("id"),
          body as Record<string, unknown>,
        ),
      });
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, error.code === "not-found" ? 404 : 400);
      }
      throw error;
    }
  });

  app.delete("/api/contacts/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      const photo = contactPhotoFile(db, occupant.id, c.req.param("id"));
      removeContact(db, occupant.id, c.req.param("id"));
      deleteContactPhotoFile(uploadsDir, photo);
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, error.code === "not-found" ? 404 : 400);
      }
      throw error;
    }
  });

  // My Tools: your own tools, their photos, and drafts made from photos.
  const toolStatus = (code: ToolError["code"]) => (code === "not-found" ? 404 : 400);
  const toolFailure = (c: Context, error: unknown) => {
    if (error instanceof ToolError) return c.json({ error: error.code }, toolStatus(error.code));
    throw error;
  };
  const photoFiles = async (c: Context): Promise<ToolPhotoFile[] | null> => {
    const form = await c.req.formData().catch(() => null);
    if (!form) return null;
    const files = form.getAll("photos").filter((item): item is File => item instanceof File);
    return Promise.all(files.map(async (file) => ({ name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) })));
  };
  app.get("/api/tools", (c) => c.json({ tools: listTools(db, ensureOccupant(db).id) }));
  app.get("/api/tools/kits", (c) => c.json({ kits: listKits(db, ensureOccupant(db).id) }));
  app.post("/api/tools/kits", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json().catch(() => null)) as { name?: unknown } | null;
    try {
      return c.json({ kit: createKit(db, occupant.id, body?.name) }, 201);
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.put("/api/tools/kits/:kitId", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json().catch(() => null)) as { name?: unknown } | null;
    try {
      return c.json({ kit: renameKit(db, occupant.id, c.req.param("kitId"), body?.name) });
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.delete("/api/tools/kits/:kitId", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeKit(db, occupant.id, c.req.param("kitId"));
      return c.json({ ok: true });
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.post("/api/tools/bulk", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json(bulkChangeTools(db, occupant.id, uploadsDir, await c.req.json().catch(() => null)));
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.post("/api/tools/:id/duplicate", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json({ tool: duplicateTool(db, occupant.id, uploadsDir, c.req.param("id"), await c.req.json().catch(() => null)) }, 201);
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.put("/api/tools/:id/photos/order", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json({ tool: setPhotoOrder(db, occupant.id, c.req.param("id"), await c.req.json().catch(() => null)) });
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.put("/api/tools/:id/photos/:photoId/framing", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json().catch(() => null)) as { framing?: unknown } | null;
    try {
      return c.json({ tool: setPhotoFraming(db, occupant.id, c.req.param("id"), c.req.param("photoId"), body?.framing) });
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.post("/api/tools", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json({ tool: createTool(db, occupant.id, await c.req.json().catch(() => null)) }, 201);
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.post("/api/tools/from-photos", async (c) => {
    const occupant = ensureOccupant(db);
    const files = await photoFiles(c);
    if (!files || files.length === 0) return c.json({ error: "photos-required" }, 400);
    return c.json(toolsFromPhotos(db, occupant.id, uploadsDir, files), 201);
  });
  app.put("/api/tools/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json({ tool: updateTool(db, occupant.id, c.req.param("id"), await c.req.json().catch(() => null)) });
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.delete("/api/tools/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeTool(db, occupant.id, uploadsDir, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.post("/api/tools/:id/photos", async (c) => {
    const occupant = ensureOccupant(db);
    const files = await photoFiles(c);
    if (!files || files.length === 0) return c.json({ error: "photos-required" }, 400);
    try {
      return c.json({ tool: addToolPhotos(db, occupant.id, uploadsDir, c.req.param("id"), files) }, 201);
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.delete("/api/tools/:id/photos/:photoId", (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json({ tool: removeToolPhoto(db, occupant.id, uploadsDir, c.req.param("id"), c.req.param("photoId")) });
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.put("/api/tools/:id/photos/:photoId/cover", (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json({ tool: setToolCover(db, occupant.id, c.req.param("id"), c.req.param("photoId")) });
    } catch (error) {
      return toolFailure(c, error);
    }
  });
  app.get("/api/tools/:id/photos/:photoId", (c) => {
    const occupant = ensureOccupant(db);
    try {
      const photo = loadToolPhoto(db, occupant.id, uploadsDir, c.req.param("id"), c.req.param("photoId"));
      if (!photo) return c.json({ error: "not-found" }, 404);
      return c.body(Buffer.from(photo.bytes), 200, {
        "content-type": photo.type,
        "cache-control": "private, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      });
    } catch (error) {
      return toolFailure(c, error);
    }
  });

  // A contact's photo: add or change it, take it away, and show it.
  app.post("/api/contacts/:id/photo", async (c) => {
    const occupant = ensureOccupant(db);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("photo");
    if (!(file instanceof File)) return c.json({ error: "photo-required" }, 400);
    try {
      const photoUrl = storeContactPhoto(db, occupant.id, uploadsDir, c.req.param("id"), {
        type: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
      return c.json({ photoUrl }, 201);
    } catch (error) {
      if (error instanceof ContactPhotoError) {
        return c.json({ error: error.code }, error.code === "not-found" ? 404 : 400);
      }
      throw error;
    }
  });

  app.delete("/api/contacts/:id/photo", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeContactPhoto(db, occupant.id, uploadsDir, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof ContactPhotoError) {
        return c.json({ error: error.code }, error.code === "not-found" ? 404 : 500);
      }
      throw error;
    }
  });

  app.get("/api/contacts/:id/photo", (c) => {
    const occupant = ensureOccupant(db);
    try {
      const photo = loadContactPhoto(db, occupant.id, uploadsDir, c.req.param("id"));
      if (!photo) return c.json({ error: "not-found" }, 404);
      return c.body(Buffer.from(photo.bytes), 200, {
        "content-type": photo.type,
        "cache-control": "private, max-age=31536000, immutable",
      });
    } catch (error) {
      if (error instanceof ContactPhotoError) return c.json({ error: error.code }, 404);
      throw error;
    }
  });

  app.post("/api/contacts/inbound", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const received = receiveInboundMessage(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json(received, 201);
    } catch (error) {
      if (error instanceof ConversationStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.get("/api/contacts/:id/messages", (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json({
        messages: listContactMessages(db, occupant.id, c.req.param("id")),
        proposedReplies: listProposedReplies(
          db,
          occupant.id,
          c.req.param("id"),
        ),
      });
    } catch (error) {
      if (error instanceof ConversationStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.post("/api/contacts/:id/messages", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const sent = await sendOccupantMessage(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
        externalActions,
      );
      return c.json(sent, 201);
    } catch (error) {
      if (error instanceof ConversationStoreError) {
        const status = error.code === "contact-missing" ? 404 : 400;
        return c.json({ error: error.code }, status);
      }
      throw error;
    }
  });

  app.post("/api/contacts/:id/replies/:changeSetId/approve", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const result = await commitSuggestedReply(
        db,
        occupant.id,
        c.req.param("id"),
        c.req.param("changeSetId"),
        externalActions,
      );
      return c.json(result);
    } catch (error) {
      if (error instanceof ConversationStoreError) {
        const status =
          error.code === "contact-missing" || error.code === "change-set-missing"
            ? 404
            : 400;
        return c.json({ error: error.code }, status);
      }
      throw error;
    }
  });

  app.post("/api/plans", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      return c.json(
        {
          plan: createPlan(
            db,
            occupant.id,
            (await c.req.json()) as Record<string, unknown>,
          ),
        },
        201,
      );
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  const notFound = new Set(["not-found", "role-not-current", "evidence-missing", "change-set-missing", "action-missing", "event-job-missing"]);
  const careerError = (c: Context, error: unknown) => {
    if (error instanceof CareerManagementStoreError || error instanceof CareerMemoryStoreError) {
      const status = notFound.has(error.code) ? 404 : error.code === "evidence-cited" ? 409 : 400;
      return c.json({ error: error.code }, status);
    }
    throw error;
  };

  app.put("/api/interviews/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const interview = updateInterview(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ interview });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.delete("/api/interviews/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeInterview(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.put("/api/offers/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const offer = updateOffer(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ offer });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.delete("/api/offers/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeOffer(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.post("/api/external-actions/:id/cancel", (c) => {
    const occupant = ensureOccupant(db);
    try {
      cancelExternalAction(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.put("/api/memory/evidence/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const evidence = updateEvidence(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ evidence });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.delete("/api/memory/evidence/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeEvidence(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.post("/api/memory/proposals/:id/withdraw", (c) => {
    const occupant = ensureOccupant(db);
    try {
      withdrawCareerFactChange(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.put("/api/plans/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const plan = updatePlan(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ plan });
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, error.code === "not-found" ? 404 : 400);
      }
      throw error;
    }
  });

  app.delete("/api/plans/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removePlan(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  app.post("/api/plans/:id/tasks", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const task = createTask(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ task }, 201);
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.put("/api/tasks/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const task = updateTask(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ task });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.delete("/api/tasks/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeTask(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.get("/api/shifts", (c) => {
    const occupant = ensureOccupant(db);
    return c.json(listShifts(db, occupant.id));
  });

  app.post("/api/roles/:id/shifts", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const shifts = addShifts(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ shifts }, 201);
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.put("/api/shifts/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const shift = changeShift(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ shift });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.delete("/api/shifts/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      const removed = removeShift(
        db,
        occupant.id,
        c.req.param("id"),
        c.req.query("scope") === "following" ? "following" : "one",
      );
      return c.json({ ok: true, removed });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.get("/api/schedule-events", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ events: listEvents(db, occupant.id) });
  });

  app.post("/api/schedule-events", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const event = addEvent(db, occupant.id, (await c.req.json()) as Record<string, unknown>);
      return c.json({ event }, 201);
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.put("/api/schedule-events/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const event = changeEvent(db, occupant.id, c.req.param("id"), (await c.req.json()) as Record<string, unknown>);
      return c.json({ event });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.delete("/api/schedule-events/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeEvent(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return careerError(c, error);
    }
  });

  app.post("/api/external-actions", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const action = await proposeExternalAction(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ action }, 201);
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.post("/api/external-actions/:id/approve", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const result = await approveExternalAction(
        db,
        occupant.id,
        c.req.param("id"),
        externalActions,
      );
      return c.json(result);
    } catch (error) {
      if (error instanceof CareerManagementStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.get("/api/documents", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ documents: listDocuments(db, occupant.id) });
  });

  app.post("/api/documents", async (c) => {
    const occupant = ensureOccupant(db);
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return c.json({ error: "file-required" }, 400);
    }
    try {
      const document = storeDocument(
        db,
        occupant.id,
        uploadsDir,
        {
          name: file.name,
          type: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
        },
        typeof form.get("category") === "string"
          ? String(form.get("category"))
          : "evidence",
      );
      return c.json({ document }, 201);
    } catch (error) {
      if (error instanceof DocumentStoreError) {
        const status = error.code === "file-too-large" ? 413 : 400;
        return c.json({ error: error.code }, status);
      }
      throw error;
    }
  });

  app.patch("/api/documents/:id", async (c) => {
    const occupant = ensureOccupant(db);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid-body" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return c.json({ error: "invalid-body" }, 400);
    }
    try {
      const document = updateDocument(
        db,
        occupant.id,
        c.req.param("id"),
        body as { name?: unknown; kind?: unknown },
      );
      return c.json({ document });
    } catch (error) {
      if (error instanceof DocumentStoreError) {
        const status = error.code === "not-found" ? 404 : 400;
        return c.json({ error: error.code }, status);
      }
      throw error;
    }
  });

  app.delete("/api/documents/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeDocument(db, occupant.id, uploadsDir, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof DocumentStoreError) {
        const status = error.code === "not-found" ? 404 : error.code === "in-use" ? 409 : 400;
        return c.json({ error: error.code }, status);
      }
      throw error;
    }
  });

  app.get("/api/documents/:id", (c) => {
    const occupant = ensureOccupant(db);
    const document = loadDocument(
      db,
      occupant.id,
      uploadsDir,
      c.req.param("id"),
    );
    if (!document) return c.json({ error: "Document not found." }, 404);
    const disposition = c.req.query("inline") === "1" ? "inline" : "attachment";
    return c.body(Buffer.from(document.bytes), 200, {
      "content-type": document.row.mediaType,
      "x-content-type-options": "nosniff",
      "content-disposition": `${disposition}; filename="${encodeURIComponent(document.row.originalName)}"`,
    });
  });

  const sendBackup = (c: Context, password: string | null) => {
    const occupant = ensureOccupant(db);
    let archive: Uint8Array;
    try {
      // A password too short to use is turned away before the backup is made.
      if (password !== null && password.length < BACKUP_PASSWORD_MIN) throw new PortabilityError("password-too-short");
      archive = createPortableArchive(db, occupant.id, uploadsDir);
      if (password !== null) archive = lockBackup(archive, password);
    } catch (error) {
      if (error instanceof PortabilityError) {
        return c.json({ error: error.code }, error.code === "password-too-short" ? 400 : 413);
      }
      throw error;
    }
    // A protected backup isn't a zip anymore, so it gets its own ending.
    return c.body(Buffer.from(archive), 200, {
      "content-type": password === null ? "application/zip" : "application/octet-stream",
      "content-disposition": `attachment; filename="${password === null ? PLAIN_BACKUP_NAME : PROTECTED_BACKUP_NAME}"`,
    });
  };

  app.get("/api/portability/export", (c) => sendBackup(c, null));

  // The password travels in the body, never the address, and is never kept.
  app.post("/api/portability/export", async (c) => {
    let password: string | null = null;
    // Media types are case-insensitive: Application/JSON is JSON too.
    if ((c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase() === "application/json") {
      const body = (await c.req.json().catch(() => null)) as { password?: unknown } | null;
      if (body && typeof body.password === "string" && body.password !== "") password = body.password;
    }
    return sendBackup(c, password);
  });

  app.post("/api/portability/restore", async (c) => {
    const occupant = ensureOccupant(db);
    const form = await c.req.formData();
    const file = form.get("archive");
    if (!(file instanceof File)) {
      return c.json({ error: "archive-required" }, 400);
    }
    try {
      const password = form.get("password");
      const restored = restorePortableArchive(
        db,
        occupant.id,
        uploadsDir,
        openBackup(new Uint8Array(await file.arrayBuffer()), typeof password === "string" ? password : null),
      );
      return c.json({ restored });
    } catch (error) {
      if (error instanceof PortabilityError) {
        const status = error.code === "archive-too-large" ? 413 : 400;
        return c.json({ error: error.code }, status);
      }
      throw error;
    }
  });

  app.get("/api/gmail", (c) => {
    const occupant = ensureOccupant(db);
    return c.json(readGmailAccount(db, occupant.id));
  });

  app.patch("/api/gmail", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const body = (await c.req.json()) as { enabled?: unknown };
      const enabled = setGmailEnabled(db, occupant.id, body.enabled);
      return c.json({ enabled });
    } catch (error) {
      if (error instanceof GmailStoreError) return c.json({ error: error.code }, 400);
      throw error;
    }
  });

  app.delete("/api/gmail", async (c) => {
    const occupant = ensureOccupant(db);
    await forgetNangoLink(readGmailNangoLink(db, occupant.id));
    disconnectGmail(db, occupant.id);
    return c.json({ connected: false });
  });

  app.post("/api/gmail/connect", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const signIn = await beginGmailSignIn(
        db,
        occupant.id,
        (await c.req.json()) as { clientId?: unknown; clientSecret?: unknown },
      );
      return c.json(signIn);
    } catch (error) {
      if (error instanceof GmailStoreError) return c.json({ error: error.code }, 400);
      throw error;
    }
  });

  app.get("/api/gmail/messages", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const threads = await searchGmail(db, occupant.id, c.req.query("q") ?? "");
      return c.json({ threads });
    } catch (error) {
      if (error instanceof GmailStoreError) return c.json({ error: error.code }, 400);
      throw error;
    }
  });

  app.get("/api/gmail/messages/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const message = await readGmail(db, occupant.id, c.req.param("id"));
      return c.json({ message });
    } catch (error) {
      if (error instanceof GmailStoreError) return c.json({ error: error.code }, 400);
      throw error;
    }
  });

  // Requests to anyone, answered on the Relay (#169).
  const requestRelay = options.requestRelay;
  const requestOrigin = options.relayPublicOrigin ?? null;
  const requestError = (c: Context, error: unknown) => {
    if (error instanceof RequestStoreError) {
      const status =
        error.code === "not-found" || error.code === "contact-missing" || error.code === "role-link-missing"
          ? 404
          : error.code === "relay-not-configured" || error.code === "request-closed" || error.code === "request-open"
            ? 409
            : 400;
      return c.json({ error: error.code }, status);
    }
    if (error instanceof RelayTransportError) return c.json({ error: "relay-unavailable" }, 502);
    throw error;
  };

  app.get("/api/requests", async (c) => {
    const occupant = ensureOccupant(db);
    const reachable = await pullReceived(db, occupant.id, requestRelay);
    const listed = await listRequests(db, occupant.id, requestRelay, requestOrigin, uploadsDir);
    const received = listReceived(db, occupant.id);
    return c.json({
      ...listed,
      stale: listed.stale || !reachable,
      received,
      waiting: received.filter((request) => request.status === "waiting").length,
      relayConfigured: Boolean(requestRelay && requestOrigin),
    });
  });

  app.post("/api/requests/received/:id/answer", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const answered = await answerReceived(
        db,
        occupant.id,
        c.req.param("id"),
        await c.req.json(),
        options.relay,
        requestOrigin,
      );
      return c.json(answered);
    } catch (error) {
      if (error instanceof ProjectionStoreError) return c.json({ error: error.code }, 400);
      return requestError(c, error);
    }
  });

  // Clears an answered request from Received; it stays in History, and Access
  // keeps any link it led to.
  app.post("/api/requests/received/:id/clear", (c) => {
    const occupant = ensureOccupant(db);
    try {
      clearReceived(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return requestError(c, error);
    }
  });

  // Deletes an answered request for good, from History too.
  app.delete("/api/requests/received/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      deleteReceived(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return requestError(c, error);
    }
  });

  // Clears a finished sent request from Sent; it stays in History.
  app.post("/api/requests/:id/clear", (c) => {
    const occupant = ensureOccupant(db);
    try {
      clearSent(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return requestError(c, error);
    }
  });

  // Clears every finished request from one list; anything still open stays.
  app.post("/api/requests/clear-finished", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json().catch(() => ({}))) as { list?: unknown };
    if (body.list !== "sent" && body.list !== "received" && body.list !== "all") {
      return c.json({ error: "list-invalid" }, 400);
    }
    const cleared =
      (body.list === "received" ? 0 : clearFinishedSent(db, occupant.id)) +
      (body.list === "sent" ? 0 : clearFinishedReceived(db, occupant.id));
    return c.json({ cleared });
  });

  // Drafts the reply to a received request in Gmail. Docier never sends it.
  app.post("/api/requests/received/:id/gmail-draft", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json().catch(() => ({}))) as { accessLink?: unknown };
    // Only a link on this Relay goes into the draft.
    const accessLink =
      typeof body.accessLink === "string" && requestOrigin && body.accessLink.startsWith(`${requestOrigin.replace(/\/+$/, "")}/r/`)
        ? body.accessLink
        : null;
    try {
      const draft = await draftGmail(db, occupant.id, receivedEmail(db, occupant.id, c.req.param("id"), accessLink, requestOrigin));
      recordActivity(db, occupant.id, { requestId: c.req.param("id"), kind: "drafted" });
      return c.json({ draft }, 201);
    } catch (error) {
      if (error instanceof GmailStoreError) return c.json({ error: error.code }, 400);
      return requestError(c, error);
    }
  });

  // Access: everyone with a link to the page, managed from the Relay menu.
  const accessError = (c: Context, error: unknown) => {
    if (error instanceof AccessStoreError) {
      const status =
        error.code === "not-found"
          ? 404
          : ["access-ended", "access-active", "page-not-published", "link-unavailable", "already-shared"].includes(error.code)
            ? 409
            : 400;
      return c.json({ error: error.code, ...(error.personId ? { personId: error.personId } : {}) }, status);
    }
    if (error instanceof ProjectionStoreError) return c.json({ error: error.code }, 400);
    if (error instanceof RelayTransportError) return c.json({ error: "relay-unavailable" }, 502);
    throw error;
  };

  app.get("/api/access", async (c) => {
    const occupant = ensureOccupant(db);
    const reachable = await pullOpens(db, occupant.id, options.relay);
    return c.json({
      page: readAccessPage(db, occupant.id),
      people: listAccess(db, occupant.id, requestOrigin),
      stale: !reachable,
      relayConfigured: Boolean(options.relay && requestOrigin),
    });
  });

  app.post("/api/access", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const person = await shareAccess(db, occupant.id, await c.req.json(), options.relay, requestOrigin);
      return c.json({ person }, 201);
    } catch (error) {
      return accessError(c, error);
    }
  });

  app.put("/api/access/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const person = await changeAccess(db, occupant.id, c.req.param("id"), await c.req.json(), options.relay, requestOrigin);
      return c.json({ person });
    } catch (error) {
      return accessError(c, error);
    }
  });

  // Names a link or changes who it's for.
  app.put("/api/access/:id/person", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const person = renameAccess(db, occupant.id, c.req.param("id"), await c.req.json(), requestOrigin);
      return c.json({ person });
    } catch (error) {
      return accessError(c, error);
    }
  });

  app.post("/api/access/:id/revoke", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const body = await c.req.json().catch(() => ({}));
      const person = await revokeAccess(db, occupant.id, c.req.param("id"), body, options.relay, requestOrigin);
      return c.json({ person });
    } catch (error) {
      return accessError(c, error);
    }
  });

  app.post("/api/access/:id/restore", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const person = await restoreAccess(db, occupant.id, c.req.param("id"), await c.req.json(), options.relay, requestOrigin);
      return c.json({ person });
    } catch (error) {
      return accessError(c, error);
    }
  });

  app.delete("/api/access/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      await removeAccess(db, occupant.id, c.req.param("id"), options.relay);
      return c.json({ ok: true });
    } catch (error) {
      return accessError(c, error);
    }
  });

  // Drafts the email carrying someone's link in Gmail. Docier never sends it.
  app.post("/api/access/:id/gmail-draft", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const draft = await draftGmail(db, occupant.id, accessEmail(db, occupant.id, c.req.param("id"), requestOrigin));
      recordActivity(db, occupant.id, { grantId: c.req.param("id"), kind: "drafted" });
      return c.json({ draft }, 201);
    } catch (error) {
      if (error instanceof GmailStoreError) return c.json({ error: error.code }, 400);
      return accessError(c, error);
    }
  });

  app.post("/api/requests", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const request = await createRequest(db, occupant.id, await c.req.json(), requestRelay, requestOrigin);
      return c.json({ request }, 201);
    } catch (error) {
      return requestError(c, error);
    }
  });

  app.post("/api/requests/seen", async (c) => {
    const occupant = ensureOccupant(db);
    const body = (await c.req.json()) as { ids?: unknown };
    const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string") : [];
    markRequestsSeen(db, occupant.id, ids.slice(0, 500));
    return c.json({ ok: true });
  });

  app.put("/api/requests/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const request = await updateRequest(db, occupant.id, c.req.param("id"), await c.req.json(), requestRelay, requestOrigin);
      return c.json({ request });
    } catch (error) {
      return requestError(c, error);
    }
  });

  app.post("/api/requests/:id/withdraw", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      await withdrawRequest(db, occupant.id, c.req.param("id"), requestRelay);
      return c.json({ ok: true });
    } catch (error) {
      return requestError(c, error);
    }
  });

  app.delete("/api/requests/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      await removeRequest(db, occupant.id, c.req.param("id"), requestRelay);
      return c.json({ ok: true });
    } catch (error) {
      return requestError(c, error);
    }
  });

  // Puts the request's link in a Gmail draft to the recipient. Docier never sends it.
  app.post("/api/requests/:id/gmail-draft", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const email = requestEmail(db, occupant.id, c.req.param("id"), requestOrigin);
      const draft = await draftGmail(db, occupant.id, email);
      return c.json({ draft }, 201);
    } catch (error) {
      if (error instanceof GmailStoreError) return c.json({ error: error.code }, 400);
      return requestError(c, error);
    }
  });

  app.post("/api/gmail/drafts", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const draft = await draftGmail(
        db,
        occupant.id,
        (await c.req.json()) as { to?: unknown; subject?: unknown; body?: unknown },
      );
      return c.json({ draft }, 201);
    } catch (error) {
      if (error instanceof GmailStoreError) return c.json({ error: error.code }, 400);
      throw error;
    }
  });

  app.get("/api/integration-catalog", async (c) => {
    const occupant = ensureOccupant(db);
    const plugins = loadPluginCatalog();
    const listed = listIntegrationCatalog(
      db,
      occupant.id,
      plugins,
      await signInNames(plugins),
    );
    return c.json({
      integrations: listed.filter((item) => item.signIn),
    });
  });

  app.post("/api/sign-in/:name", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const ready = await readySignIn(c.req.param("name"));
      const connectLink = await createNangoConnectLink(
        ready.runtime,
        occupant.id,
        ready.match.uniqueKey,
      );
      return c.json({ connectLink });
    } catch (error) {
      const failure = signInFailure(error);
      if (failure) return c.json({ error: failure.error }, failure.status);
      throw error;
    }
  });

  app.post("/api/sign-in/:name/ready", async (c) => {
    const occupant = ensureOccupant(db);
    const name = c.req.param("name");
    try {
      const ready = await readySignIn(name);
      const found = await findNangoConnection(ready.runtime, occupant.id, ready.match.uniqueKey);
      if (!found) return c.json({ connected: false });
      const link = { connectionId: found.connectionId, providerKey: ready.match.uniqueKey };
      if (name === "gmail") {
        const email = await connectNangoGmail(db, occupant.id, link);
        return c.json({ connected: true, email });
      }
      saveNangoIntegration(db, occupant.id, name, link, loadPluginCatalog());
      return c.json({ connected: true });
    } catch (error) {
      const failure = signInFailure(error);
      if (failure) return c.json({ error: failure.error }, failure.status);
      throw error;
    }
  });

  app.put("/api/integration-catalog/:name", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const body = (await c.req.json()) as { values?: unknown };
      saveIntegrationCatalog(
        db,
        occupant.id,
        c.req.param("name"),
        body.values,
        loadPluginCatalog(),
      );
      return c.json({ configured: true });
    } catch (error) {
      if (error instanceof IntegrationCatalogError) return c.json({ error: error.code }, 400);
      throw error;
    }
  });

  app.patch("/api/integration-catalog/:name", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const body = (await c.req.json()) as { enabled?: unknown };
      const enabled = setIntegrationEnabled(
        db,
        occupant.id,
        c.req.param("name"),
        body.enabled,
        loadPluginCatalog(),
      );
      return c.json({ enabled });
    } catch (error) {
      if (error instanceof IntegrationCatalogError) return c.json({ error: error.code }, 400);
      throw error;
    }
  });

  app.delete("/api/integration-catalog/:name", async (c) => {
    const occupant = ensureOccupant(db);
    const name = c.req.param("name");
    try {
      await forgetNangoLink(readIntegrationNangoLink(db, occupant.id, name));
      removeIntegrationCatalog(db, occupant.id, name, loadPluginCatalog());
      return c.json({ configured: false });
    } catch (error) {
      if (error instanceof IntegrationCatalogError) return c.json({ error: error.code }, 400);
      throw error;
    }
  });

  app.get("/api/integrations", (c) => {
    const occupant = ensureOccupant(db);
    return c.json({ integrations: listIntegrations(db, occupant.id) });
  });

  app.post("/api/integrations", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const integration = saveIntegration(
        db,
        occupant.id,
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ integration }, 201);
    } catch (error) {
      if (error instanceof IntegrationStoreError) {
        return c.json({ error: error.code }, 400);
      }
      throw error;
    }
  });

  app.put("/api/integrations/:id", async (c) => {
    const occupant = ensureOccupant(db);
    try {
      const integration = updateIntegration(
        db,
        occupant.id,
        c.req.param("id"),
        (await c.req.json()) as Record<string, unknown>,
      );
      return c.json({ integration });
    } catch (error) {
      if (error instanceof IntegrationStoreError) {
        return c.json({ error: error.code }, error.code === "not-found" ? 404 : 400);
      }
      throw error;
    }
  });

  app.delete("/api/integrations/:id", (c) => {
    const occupant = ensureOccupant(db);
    try {
      removeIntegration(db, occupant.id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof IntegrationStoreError) {
        return c.json({ error: error.code }, 404);
      }
      throw error;
    }
  });

  return app;
}

async function signInNames(
  plugins: ReturnType<typeof loadPluginCatalog>,
): Promise<Set<string>> {
  const names = new Set<string>();
  const runtime = nangoRuntime();
  if (!runtime) return names;
  try {
    const integrations = await loadNangoIntegrations(runtime);
    if (matchNangoIntegration("gmail", integrations)) names.add("gmail");
    for (const plugin of plugins) {
      if (offeredPlugin(plugin) && matchNangoIntegration(plugin.name, integrations)) {
        names.add(plugin.name);
      }
    }
  } catch {
    return names;
  }
  return names;
}

async function readySignIn(name: string) {
  const plugins = loadPluginCatalog();
  if (name !== "gmail") {
    const plugin = plugins.find((item) => item.name === name);
    if (!plugin) throw new IntegrationCatalogError("integration-unknown");
    if (!offeredPlugin(plugin)) throw new IntegrationCatalogError("integration-unavailable");
  }
  const runtime = nangoRuntime();
  if (!runtime) throw new NangoRequestError("sign-in-unavailable");
  let integrations;
  try {
    integrations = await loadNangoIntegrations(runtime);
  } catch {
    throw new NangoRequestError("sign-in-unavailable");
  }
  const match = matchNangoIntegration(name, integrations);
  if (!match) throw new NangoRequestError("sign-in-unavailable");
  return { runtime, match };
}

function signInFailure(error: unknown): { error: string; status: 400 | 502 } | null {
  if (error instanceof IntegrationCatalogError || error instanceof GmailStoreError) {
    return { error: error.code, status: 400 };
  }
  if (error instanceof NangoRequestError) {
    return { error: error.code, status: error.code === "sign-in-failed" ? 502 : 400 };
  }
  return null;
}

function offeredPlugin(plugin: ThirdPartyPlugin): boolean {
  return signInOffered(plugin);
}

async function forgetNangoLink(
  link: { connectionId: string; providerKey: string } | null,
): Promise<void> {
  const runtime = nangoRuntime();
  if (!link || !runtime) return;
  try {
    await deleteNangoConnection(runtime, link);
  } catch {
    // Remove still finishes in Docier when the helper cannot be reached.
  }
}

async function withResidenceCoordinates(
  input: Record<string, unknown>,
  lookup: (query: string) => Promise<{ latitude: number; longitude: number } | null>,
): Promise<Record<string, unknown>> {
  const latitude = Number(input.latitude);
  const longitude = Number(input.longitude);
  if (Number.isFinite(latitude) && Number.isFinite(longitude)) return input;
  const address = typeof input.address === "string" ? input.address.trim() : "";
  if (!address) return input;
  try {
    const found = await lookup(address);
    if (!found) return { ...input, latitude: null, longitude: null };
    return { ...input, latitude: found.latitude, longitude: found.longitude };
  } catch {
    return { ...input, latitude: null, longitude: null };
  }
}

async function ensureProfileLocation(
  db: DatabaseSync,
  occupantId: string,
  lookup: (query: string) => Promise<{ latitude: number; longitude: number } | null>,
) {
  const profile = readProfile(db, occupantId);
  const place = profilePlace(profile);
  if (!place || profile.addressLatitude != null) return;
  try {
    const found = await lookup(place);
    if (!found) return;
    db.prepare(
      `UPDATE profiles SET address_latitude = ?, address_longitude = ?
       WHERE occupant_id = ?`,
    ).run(found.latitude, found.longitude, occupantId);
  } catch {
    /* a missing pin can be placed on the next save */
  }
}

async function locateProfileAddress(
  previous: ProfileRow,
  input: Record<string, unknown>,
  lookup: (query: string) => Promise<{ latitude: number; longitude: number } | null>,
): Promise<{ latitude: number | null; longitude: number | null }> {
  const prepared = prepareProfile(input);
  if (!prepared.ok) return { latitude: null, longitude: null };
  const nextPlace = profilePlace(prepared.value);
  if (!nextPlace) return { latitude: null, longitude: null };
  if (
    nextPlace === profilePlace(previous) &&
    previous.addressLatitude != null &&
    previous.addressLongitude != null
  ) {
    return {
      latitude: previous.addressLatitude,
      longitude: previous.addressLongitude,
    };
  }
  try {
    const found = await lookup(nextPlace);
    return {
      latitude: found?.latitude ?? null,
      longitude: found?.longitude ?? null,
    };
  } catch {
    return { latitude: null, longitude: null };
  }
}

function parseResumeAsides(raw: unknown): ResumeAside[] | null {
  if (!raw || typeof raw !== "object") return null;
  const asides = (raw as { asides?: unknown }).asides;
  if (!Array.isArray(asides)) return null;
  const parsed: ResumeAside[] = [];
  for (const entry of asides) {
    if (!entry || typeof entry !== "object") return null;
    const row = entry as Record<string, unknown>;
    const kind = row.kind === "school" ? "school" : row.kind === "job" ? "job" : null;
    if (!kind || typeof row.title !== "string" || typeof row.organization !== "string") return null;
    parsed.push({
      kind,
      title: row.title,
      organization: row.organization,
      startDate: typeof row.startDate === "string" ? row.startDate : "",
      endDate: typeof row.endDate === "string" ? row.endDate : "",
    });
  }
  return parsed;
}

function parseResumeApply(raw: unknown): {
  resumeId: string;
  updates: ComparedRoleUpdate[];
  created: ExtractedResume;
  asides: ResumeAside[];
} | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  if (typeof body.resumeId !== "string" || !body.resumeId.trim() || !Array.isArray(body.updates)) return null;
  const updates: ComparedRoleUpdate[] = [];
  for (const entry of body.updates) {
    if (!entry || typeof entry !== "object") return null;
    const row = entry as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id.trim()) return null;
    updates.push({
      id: row.id.trim(),
      kind: row.kind === "school" ? "school" : "job",
      title: typeof row.title === "string" ? row.title : "",
      organization: typeof row.organization === "string" ? row.organization : "",
      location: typeof row.location === "string" ? row.location : "",
      startDate: typeof row.startDate === "string" ? row.startDate : "",
      endDate: typeof row.endDate === "string" ? row.endDate : "",
      isCurrent: row.isCurrent === true,
      description: typeof row.description === "string" ? row.description : "",
      achievements: Array.isArray(row.achievements)
        ? row.achievements.filter((line): line is string => typeof line === "string")
        : [],
    });
  }
  const created = parseExtractedResume(body.created ?? {});
  const asides = parseResumeAsides({ asides: body.asides ?? [] });
  if (!created || !asides) return null;
  return { resumeId: body.resumeId.trim(), updates, created, asides };
}

function profilePlace(profile: {
  address: string;
  city: string;
  state: string;
}): string {
  return [profile.address, profile.city, profile.state].filter(Boolean).join(", ");
}

/** Access tokens travel in the Authorization header, never in the address. */
function bearerToken(header: string | undefined): string | null {
  // The scheme name is case-insensitive (RFC 9110); the token keeps its case.
  const match = /^bearer\s+(.+)$/i.exec(header?.trim() ?? "");
  return match?.[1]?.trim() || null;
}
