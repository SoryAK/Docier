import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  COMMAND_SYSTEM_PROMPT,
  DRAFT_STORY_SYSTEM_PROMPT,
  EXTRACT_FACTS_SYSTEM_PROMPT,
  INSPECT_SYSTEM_PROMPT,
  MAIL_DRAFT_SYSTEM_PROMPT,
  SUGGEST_REPLY_SYSTEM_PROMPT,
  calendarAsk,
  calendarEventsLine,
  calendarEventsQuery,
  calendarUnavailableLine,
  calendarUnreadLine,
  githubAccountLine,
  githubAsk,
  githubUnavailableLine,
  githubUnreadLine,
  presentCalendarEvents,
  gmailSearchQuery,
  mailAsk,
  presentGithubAccount,
  mailSnippetsLine,
  mailUnavailableLine,
  mailUnreadLine,
  parseExtractedWorklogFacts,
  parseMailDraft,
  parseSuggestedReply,
  planAgentRun,
  presentCommandHistory,
  type AgentRun,
  type ChangeSet,
  type CommandSpeaker,
} from "../core/index";
import {
  connectedAccountsLine,
  connectionToolLine,
  connectionToolsLine,
  connectionUnreadLine,
  dedicatedConnection,
  mentionsConnection,
  pickReadTool,
} from "../core/connection-access";
import { parseStoryDraft, storySide, type StoryDraft } from "../core/impact-story";
import { thirdPartyBlock, type ThirdPartyPlugin } from "../core/plugins";
import { draftGmail, GmailStoreError, readGmailAccount, searchGmail } from "./gmail";
import { loadPluginCatalog, readIntegrationNangoLink } from "./integration-catalog";
import { readConnectedTool } from "./mcp-read";
import { nangoAccessToken, nangoProxy, nangoRuntime } from "./nango";
import { loadLatestModelConnection } from "./models";
import {
  completeOpenAiChat,
  isAbortError,
  type CompleteFn,
} from "./openai-compat";
import { persistSuggestedReply, readContactThread, ConversationStoreError } from "./conversation";
import { readProfile } from "./occupant";
import { listWorklog, persistWorklogFactProposals, WorklogStoreError } from "./worklog";
import { readWorkMap } from "./work-map";

type JsonObject = Record<string, unknown>;

const activeOccupantRuns = new Set<string>();

export type AgencyChangeSetSummary = {
  id: string;
  purpose: string;
  destination: string;
};

export type AgencyRunResult = {
  run: AgentRun & {
    answer: string | null;
    model: string | null;
    changeSet: AgencyChangeSetSummary | null;
    /** A story the assistant proposes for one achievement; the run saves nothing. */
    storyDraft: StoryDraft | null;
  };
};

export async function runAgency(
  db: DatabaseSync,
  occupantId: string,
  input: JsonObject,
  complete: CompleteFn = completeOpenAiChat,
  signal?: AbortSignal,
): Promise<AgencyRunResult> {
  const connection = loadLatestModelConnection(db, occupantId);
  const now = new Date().toISOString();
  const planned = planAgentRun({
    id: randomUUID(),
    occupantId,
    purpose: input.purpose,
    scope: input.scope,
    grant: input.grant,
    hosting: connection?.hosting ?? null,
    now,
  });
  if (!planned.ok) throw new AgencyStoreError(planned.error);
  if (!connection) throw new AgencyStoreError("model-missing");
  if (activeOccupantRuns.has(occupantId)) {
    throw new AgencyStoreError("model-busy");
  }

  const occupantPrompt =
    typeof input.prompt === "string" ? input.prompt.trim() : "";
  if (planned.value.purpose === "command" && !occupantPrompt) {
    throw new AgencyStoreError("prompt-required");
  }
  const history = parseCommandHistory(input.history);
  const mail = await commandMail(db, occupantId, planned.value, occupantPrompt);
  const github = await commandGithub(db, occupantId, planned.value, occupantPrompt);
  const calendar = await commandCalendar(db, occupantId, planned.value, occupantPrompt);
  const connections = await commandConnections(db, occupantId, planned.value, occupantPrompt);
  const context = loadRunContext(
    db,
    occupantId,
    planned.value,
    occupantPrompt,
    history,
    mail,
    github,
    calendar,
    connections,
  );
  if (!context.ok) throw new AgencyStoreError(context.error);

  activeOccupantRuns.add(occupantId);
  insertRun(db, planned.value, {
    purpose: planned.value.purpose,
    scope: planned.value.scope,
    grant: planned.value.grant,
    hosting: connection.hosting,
    model: connection.model,
    prompt: occupantPrompt || undefined,
  });

  const local = connection.hosting === "local";

  let reply: { text: string; model: string };
  try {
    reply = await complete({
      baseUrl: connection.baseUrl,
      apiKey: connection.apiKey,
      model: connection.model,
      messages: [
        { role: "system", content: context.prompt },
        { role: "user", content: context.userContent },
      ],
      signal,
      jsonObject: context.jsonObject,
      keepAlive: local ? 0 : undefined,
      contextTokens: local ? 8192 : undefined,
    });
  } catch (error) {
    const failed: AgentRun = {
      ...planned.value,
      status: "failed",
      completedAt: new Date().toISOString(),
    };
    finishRun(db, failed, {
      kind: "error",
      message:
        error instanceof Error ? error.message : "The model could not finish this.",
    });
    throw new AgencyStoreError(
      isAbortError(error) ? "model-cancelled" : "model-failed",
    );
  } finally {
    activeOccupantRuns.delete(occupantId);
  }

  const completed: AgentRun = {
    ...planned.value,
    status: "completed",
    completedAt: new Date().toISOString(),
  };

  const scope = planned.value.scope;
  if (planned.value.purpose === "extract-facts" && scope.type === "worklog") {
    const entry = listWorklog(db, occupantId).find(
      (item) => item.id === scope.id,
    );
    if (!entry) throw new AgencyStoreError("entry-missing");
    const proposals = parseExtractedWorklogFacts(reply.text, entry);
    let changeSet: ChangeSet | null;
    try {
      changeSet = await persistWorklogFactProposals(
        db,
        occupantId,
        entry.id,
        proposals,
      );
    } catch (error) {
      const failed: AgentRun = {
        ...planned.value,
        status: "failed",
        completedAt: new Date().toISOString(),
      };
      finishRun(db, failed, {
        kind: "error",
        message:
          error instanceof Error ? error.message : "Could not record the Change Set.",
      });
      if (error instanceof WorklogStoreError) {
        throw new AgencyStoreError(error.code);
      }
      throw error;
    }
    finishRun(db, completed, {
      kind: "change-set",
      changeSetId: changeSet?.id ?? null,
      model: reply.model,
    });
    return {
      run: {
        ...completed,
        answer: null,
        model: reply.model,
        changeSet: summarizeChangeSet(changeSet),
        storyDraft: null,
      },
    };
  }

  if (
    planned.value.purpose === "suggest-reply" &&
    planned.value.scope.type === "contact"
  ) {
    const body = parseSuggestedReply(reply.text);
    let changeSet: ChangeSet | null;
    try {
      changeSet = await persistSuggestedReply(
        db,
        occupantId,
        planned.value.scope.id,
        body,
      );
    } catch (error) {
      const failed: AgentRun = {
        ...planned.value,
        status: "failed",
        completedAt: new Date().toISOString(),
      };
      finishRun(db, failed, {
        kind: "error",
        message:
          error instanceof Error ? error.message : "Could not record the draft.",
      });
      if (error instanceof ConversationStoreError) {
        throw new AgencyStoreError(error.code);
      }
      throw error;
    }
    finishRun(db, completed, {
      kind: "change-set",
      changeSetId: changeSet?.id ?? null,
      model: reply.model,
    });
    return {
      run: {
        ...completed,
        answer: null,
        model: reply.model,
        changeSet: summarizeChangeSet(changeSet),
        storyDraft: null,
      },
    };
  }

  if (planned.value.purpose === "draft-story" && context.story) {
    const draft = parseStoryDraft(reply.text, context.story.material, context.story.evidenceIds);
    if (!draft.ok) {
      // A reply that isn't a story is reported as such; nothing is kept from it.
      const unreadable: AgentRun = { ...completed, status: "failed" };
      finishRun(db, unreadable, { kind: "error", message: draft.error, model: reply.model });
      return {
        run: { ...unreadable, answer: draft.error, model: reply.model, changeSet: null, storyDraft: null },
      };
    }
    finishRun(db, completed, { kind: "story-draft", draft: draft.value, model: reply.model });
    return {
      run: { ...completed, answer: null, model: reply.model, changeSet: null, storyDraft: draft.value },
    };
  }

  const answer = await commandAnswer(db, occupantId, mail, reply.text);
  finishRun(db, completed, {
    kind: "answer",
    text: answer,
    model: reply.model,
  });
  return {
    run: {
      ...completed,
      answer,
      model: reply.model,
      changeSet: null,
      storyDraft: null,
    },
  };
}

type CommandMail = {
  draft: boolean;
  section: string;
};

async function commandMail(
  db: DatabaseSync,
  occupantId: string,
  run: AgentRun,
  prompt: string,
): Promise<CommandMail> {
  if (run.purpose !== "command" || run.scope.type !== "home") {
    return { draft: false, section: "" };
  }
  const ask = mailAsk(prompt);
  if (!ask) return { draft: false, section: "" };
  const account = readGmailAccount(db, occupantId);
  if (!account.connected || !account.enabled) {
    return { draft: false, section: mailUnavailableLine() };
  }
  if (ask === "draft") return { draft: true, section: "" };
  try {
    const threads = await searchGmail(db, occupantId, gmailSearchQuery(prompt));
    return { draft: false, section: mailSnippetsLine(threads.map((thread) => thread.snippet)) };
  } catch (error) {
    if (error instanceof GmailStoreError) return { draft: false, section: mailUnreadLine() };
    throw error;
  }
}

async function commandGithub(
  db: DatabaseSync,
  occupantId: string,
  run: AgentRun,
  prompt: string,
): Promise<string> {
  if (run.purpose !== "command" || run.scope.type !== "home") return "";
  if (!githubAsk(prompt)) return "";
  const link = readEnabledGithubLink(db, occupantId);
  const runtime = nangoRuntime();
  if (!link || !runtime) return githubUnavailableLine();
  try {
    const user = await nangoProxy(runtime, {
      method: "GET",
      path: "user",
      providerConfigKey: link.providerKey,
      connectionId: link.connectionId,
    });
    const repos = await nangoProxy(runtime, {
      method: "GET",
      path: "user/repos?sort=updated&per_page=8",
      providerConfigKey: link.providerKey,
      connectionId: link.connectionId,
    });
    if (!user.ok || !repos.ok) return githubUnreadLine();
    return githubAccountLine(presentGithubAccount(await user.json(), await repos.json()));
  } catch {
    return githubUnreadLine();
  }
}

function readEnabledGithubLink(
  db: DatabaseSync,
  occupantId: string,
): { connectionId: string; providerKey: string } | null {
  const row = db
    .prepare(
      `SELECT enabled FROM integration_accounts WHERE occupant_id = ? AND name = 'github'`,
    )
    .get(occupantId) as { enabled: number } | undefined;
  if (!row || row.enabled !== 1) return null;
  return readIntegrationNangoLink(db, occupantId, "github");
}

async function commandCalendar(
  db: DatabaseSync,
  occupantId: string,
  run: AgentRun,
  prompt: string,
): Promise<string> {
  if (run.purpose !== "command" || run.scope.type !== "home") return "";
  if (!calendarAsk(prompt)) return "";
  const link = readEnabledCalendarLink(db, occupantId);
  const runtime = nangoRuntime();
  if (!link || !runtime) return calendarUnavailableLine();
  try {
    const response = await nangoProxy(runtime, {
      method: "GET",
      path: calendarEventsQuery(new Date()),
      providerConfigKey: link.providerKey,
      connectionId: link.connectionId,
    });
    if (!response.ok) return calendarUnreadLine();
    return calendarEventsLine(presentCalendarEvents(await response.json()));
  } catch {
    return calendarUnreadLine();
  }
}

function readEnabledCalendarLink(
  db: DatabaseSync,
  occupantId: string,
): { connectionId: string; providerKey: string } | null {
  const row = db
    .prepare(
      `SELECT enabled FROM integration_accounts WHERE occupant_id = ? AND name = 'google-calendar'`,
    )
    .get(occupantId) as { enabled: number } | undefined;
  if (!row || row.enabled !== 1) return null;
  return readIntegrationNangoLink(db, occupantId, "google-calendar");
}

async function commandConnections(
  db: DatabaseSync,
  occupantId: string,
  run: AgentRun,
  prompt: string,
): Promise<string> {
  if (run.purpose !== "command" || run.scope.type !== "home") return "";
  const accounts = enabledAccounts(db, occupantId);
  const lines = [connectedAccountsLine(accounts)];
  const runtime = nangoRuntime();
  for (const account of accounts) {
    if (dedicatedConnection(account.name) || !mentionsConnection(prompt, account)) continue;
    if (!account.endpoint || !account.link || !runtime || !offeredEndpoint(account.plugin)) {
      lines.push(connectionUnreadLine(account.displayName));
      continue;
    }
    try {
      const token = await nangoAccessToken(runtime, account.link);
      if (!token) {
        lines.push(connectionUnreadLine(account.displayName));
        continue;
      }
      const read = await readConnectedTool(account.endpoint, token, (tools) => pickReadTool(prompt, tools));
      lines.push(
        read.tool
          ? connectionToolLine(account.displayName, read.tool, read.text)
          : connectionToolsLine(account.displayName, read.tools),
      );
    } catch {
      lines.push(connectionUnreadLine(account.displayName));
    }
  }
  return lines.filter(Boolean).join("\n");
}

type EnabledAccount = {
  name: string;
  displayName: string;
  description: string;
  endpoint: string | null;
  link: { connectionId: string; providerKey: string } | null;
  plugin: ThirdPartyPlugin | null;
};

function enabledAccounts(db: DatabaseSync, occupantId: string): EnabledAccount[] {
  const plugins = loadPluginCatalog();
  const accounts: EnabledAccount[] = [];
  const gmail = readGmailAccount(db, occupantId);
  if (gmail.connected && gmail.enabled) {
    accounts.push({
      name: "gmail",
      displayName: "Gmail",
      description: "Search mail and save a draft. Docier does not send mail.",
      endpoint: null,
      link: null,
      plugin: null,
    });
  }
  const saved = db
    .prepare(
      `SELECT name, enabled, nango_connection_id, nango_provider_key
       FROM integration_accounts WHERE occupant_id = ? AND enabled = 1`,
    )
    .all(occupantId) as Array<{
    name: string;
    enabled: number;
    nango_connection_id: string | null;
    nango_provider_key: string | null;
  }>;
  for (const row of saved) {
    const plugin = plugins.find((item) => item.name === row.name);
    if (!plugin) continue;
    accounts.push({
      name: plugin.name,
      displayName: plugin.displayName,
      description: plugin.description,
      endpoint: plugin.endpoint,
      link:
        row.nango_connection_id && row.nango_provider_key
          ? { connectionId: row.nango_connection_id, providerKey: row.nango_provider_key }
          : null,
      plugin,
    });
  }
  return accounts;
}

function offeredEndpoint(plugin: ThirdPartyPlugin | null): boolean {
  if (!plugin) return false;
  const block = thirdPartyBlock(plugin);
  return block === null || block === "outside-career";
}

async function commandAnswer(
  db: DatabaseSync,
  occupantId: string,
  mail: CommandMail,
  text: string,
): Promise<string> {
  if (!mail.draft) return text;
  const draft = parseMailDraft(text);
  if (!draft) return "A draft needs a recipient, a subject, and a message.";
  try {
    await draftGmail(db, occupantId, draft);
  } catch (error) {
    if (error instanceof GmailStoreError) return "Could not save that draft.";
    throw error;
  }
  return "Draft saved in Gmail. It is not sent.";
}

function loadRunContext(
  db: DatabaseSync,
  occupantId: string,
  run: AgentRun,
  occupantPrompt: string,
  history: Array<{ speaker: CommandSpeaker; body: string }>,
  mail: CommandMail,
  github: string,
  calendar: string,
  connections: string,
):
  | {
      ok: true;
      prompt: string;
      userContent: string;
      jsonObject: boolean;
      story?: { material: string; evidenceIds: string[] };
    }
  | { ok: false; error: string } {
  const scope = run.scope;
  if (scope.type === "home") {
    return {
      ok: true,
      prompt: mail.draft ? MAIL_DRAFT_SYSTEM_PROMPT : COMMAND_SYSTEM_PROMPT,
      jsonObject: mail.draft,
      userContent: homeVaultGist(
        db,
        occupantId,
        occupantPrompt,
        history,
        [mail.section, github, calendar, connections].filter(Boolean).join("\n"),
      ),
    };
  }
  if (scope.type === "contact") {
    try {
      const thread = readContactThread(db, occupantId, scope.id);
      return {
        ok: true,
        prompt: SUGGEST_REPLY_SYSTEM_PROMPT,
        jsonObject: true,
        userContent: [
          `Contact: ${thread.contact.name}`,
          thread.contact.email ? `Email: ${thread.contact.email}` : "",
          "Thread:",
          ...thread.messages.map(
            (message) =>
              `[${message.direction}] ${message.body}`,
          ),
        ]
          .filter(Boolean)
          .join("\n"),
      };
    } catch {
      return { ok: false, error: "contact-missing" };
    }
  }
  if (scope.type === "achievement" && run.purpose === "draft-story") {
    return storyContext(db, occupantId, scope.roleId, scope.achievementId);
  }
  if (scope.type !== "worklog") {
    return { ok: false, error: "scope-required" };
  }
  const entry = listWorklog(db, occupantId).find(
    (item) => item.id === scope.id,
  );
  if (!entry) return { ok: false, error: "entry-missing" };
  return {
    ok: true,
    prompt:
      run.purpose === "extract-facts"
        ? EXTRACT_FACTS_SYSTEM_PROMPT
        : INSPECT_SYSTEM_PROMPT,
    jsonObject: run.purpose === "extract-facts",
    userContent: [
      `Worklog title: ${entry.title}`,
      `Occurred on: ${entry.occurredOn}`,
      entry.project ? `Project: ${entry.project}` : "",
      entry.content,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

const STORY_SOURCE_TEXT_MAX = 4000;
const STORY_SOURCES_MAX = 8;

/** The page text saved when a source was linked, if the page could be read then. */
function capturedPageText(db: DatabaseSync, occupantId: string, evidenceId: string | null): string {
  if (!evidenceId) return "";
  const row = db
    .prepare("SELECT content_json FROM evidence WHERE id = ? AND occupant_id = ?")
    .get(evidenceId, occupantId) as { content_json: string } | undefined;
  if (!row) return "";
  try {
    const text = (JSON.parse(row.content_json) as { text?: unknown }).text;
    return typeof text === "string" ? text.trim().slice(0, STORY_SOURCE_TEXT_MAX) : "";
  } catch {
    return "";
  }
}

/**
 * What the assistant may use for one story: the achievement, its job, the story
 * so far and its sources. `material` is the same text without the ids, so a
 * number is checked against what the owner could read, not against an id.
 */
function storyContext(
  db: DatabaseSync,
  occupantId: string,
  roleId: string,
  achievementId: string,
):
  | { ok: true; prompt: string; userContent: string; jsonObject: boolean; story: { material: string; evidenceIds: string[] } }
  | { ok: false; error: string } {
  const role = readWorkMap(db, occupantId).roles.find((item) => item.id === roleId);
  const index = role?.achievementIds?.indexOf(achievementId) ?? -1;
  if (!role || index < 0) return { ok: false, error: "entry-missing" };
  const title = role.achievementTitles?.[index] ?? "";
  const statement = role.achievements[index] ?? "";
  const date = role.achievementDates?.[index] ?? "";
  const story = role.achievementStories?.[index] ?? null;
  const sources = role.linkedEvidence
    .filter((item) => item.pin?.kind === "achievement" && item.pin.id === achievementId)
    .slice(0, STORY_SOURCES_MAX);
  // Each line is a label for the model and the owner's own value. Only values
  // count as material, so a label such as "Source 2" never vouches for a number.
  const lines: Array<{ label: string; value: string }> = [];
  const add = (label: string, value: string) => {
    if (value) lines.push({ label, value });
  };
  add("Achievement", title || statement);
  if (title) add("What happened", statement);
  add("Date", date);
  add("Job", `${role.title}${role.organization ? ` at ${role.organization}` : ""}`);
  add("Dates", `${role.startDate}${role.isCurrent ? " to now" : role.endDate ? ` to ${role.endDate}` : ""}`);
  add("Job description", role.description);
  if (story) {
    add("Story so far, problem", story.problem);
    add("Story so far, what I did", story.action);
    add("Story so far, result", story.result);
    for (const number of story.numbers) add("Story so far, number", `${number.value} ${number.label}`.trim());
  }
  const sourceLines: Array<{ heading: string; id: string; fields: Array<[string, string]> }> = sources.map((item, position) => ({
    heading: `Source ${position + 1}`,
    id: item.id,
    fields: [
      ["Title", item.title],
      ["Outlet", item.outlet],
      ["Published", item.publishedOn],
      ["Quote", item.quote],
      ["Page text", capturedPageText(db, occupantId, item.evidenceId)],
    ],
  }));
  const material = [
    ...lines.map((line) => line.value),
    ...sourceLines.flatMap((source) => source.fields.map(([, value]) => value)),
  ]
    .filter(Boolean)
    .join("\n");
  const userContent = [
    ...lines.map((line) => `${line.label}: ${line.value}`),
    ...sourceLines.flatMap((source, position) => {
      const side = storySide(sources[position]!.pin?.kind === "achievement" ? sources[position]!.pin : null);
      return [
        `${source.heading} (id: ${source.id}), currently backs ${side === "problem" ? "the problem" : "my response"}:`,
        ...source.fields.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`),
      ];
    }),
  ].join("\n");
  return {
    ok: true,
    prompt: DRAFT_STORY_SYSTEM_PROMPT,
    jsonObject: true,
    userContent,
    story: { material, evidenceIds: sources.map((item) => item.id) },
  };
}

function homeVaultGist(
  db: DatabaseSync,
  occupantId: string,
  prompt: string,
  history: Array<{ speaker: CommandSpeaker; body: string }>,
  mailSection: string,
): string {
  const profile = readProfile(db, occupantId);
  const worklog = listWorklog(db, occupantId).slice(0, 5);
  const contacts = db
    .prepare(
      `SELECT name FROM contacts WHERE occupant_id = ? ORDER BY created_at DESC LIMIT 8`,
    )
    .all(occupantId) as Array<{ name: string }>;
  const conversation = presentCommandHistory(history);
  return [
    `Occupant: ${profile.fullName || "unnamed"}`,
    profile.headline ? `Headline: ${profile.headline}` : "",
    worklog.length
      ? `Recent Worklog: ${worklog.map((entry) => entry.title).join("; ")}`
      : "Recent Worklog: none",
    contacts.length
      ? `My Network: ${contacts.map((contact) => contact.name).join("; ")}`
      : "My Network: none",
    conversation ? `Conversation:\n${conversation}` : "",
    mailSection,
    `Command: ${prompt}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function parseCommandHistory(
  value: unknown,
): Array<{ speaker: CommandSpeaker; body: string }> {
  if (!Array.isArray(value)) return [];
  const rows: Array<{ speaker: CommandSpeaker; body: string }> = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const speaker: CommandSpeaker | null =
      record.speaker === "proforna"
        ? "proforna"
        : record.speaker === "occupant"
          ? "occupant"
          : null;
    const body = typeof record.body === "string" ? record.body.trim() : "";
    if (!speaker || !body) continue;
    rows.push({ speaker, body });
  }
  return rows;
}

function summarizeChangeSet(
  changeSet: ChangeSet | null,
): AgencyChangeSetSummary | null {
  if (!changeSet) return null;
  return {
    id: changeSet.id,
    purpose: changeSet.purpose,
    destination: changeSet.destination,
  };
}

function insertRun(
  db: DatabaseSync,
  run: AgentRun,
  inputs: JsonObject,
) {
  db.prepare(
    `INSERT INTO agent_runs
      (id, occupant_id, purpose, capability_grant_json, inputs_json, outputs_json,
       status, created_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    run.id,
    run.occupantId,
    run.purpose,
    JSON.stringify(run.grant),
    JSON.stringify(inputs),
    "{}",
    run.status,
    run.createdAt,
    run.completedAt,
  );
}

function finishRun(db: DatabaseSync, run: AgentRun, outputs: JsonObject) {
  db.prepare(
    `UPDATE agent_runs
        SET status = ?, outputs_json = ?, completed_at = ?
      WHERE id = ? AND occupant_id = ?`,
  ).run(
    run.status,
    JSON.stringify(outputs),
    run.completedAt,
    run.id,
    run.occupantId,
  );
}

export class AgencyStoreError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
