import { useEffect, useRef, useState } from "react";
import { useFullscreenChatFocus } from "./fullscreen-chat";
import { Button } from "@astryxdesign/core/Button";
import {
  ChatComposer,
  ChatComposerDrawer,
  ChatComposerInput,
  ChatLayout,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  type ChatComposerInputHandle,
} from "@astryxdesign/core/Chat";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Icon } from "@astryxdesign/core/Icon";
import { Markdown } from "@astryxdesign/core/Markdown";
import { formatHistoryPeriod } from "@core/career-history";
import { matchStoryRequest, mentionsStory } from "@core/impact-story";
import type { WorkMapRole } from "@core/work-map";
import { ArrowLeft, AtSign, Check, ChevronDown, Copy, Paperclip, Pencil, Plus, Trash2 } from "lucide-react";
import type { AssistantAction } from "@core/assistant-panel";
import { clampFloat, floatSize } from "@core/assistant-panel";
import { AchievementPopout } from "./AchievementPopout";
import { AssistantPanelHead, FloatingChatHead } from "./AssistantPanel";
import "./home-chat.css";

export type ChatRole = {
  id: string;
  organization: string;
  title: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
};

type SessionSummary = {
  id: string;
  title: string;
  updatedAt: string;
};

type SessionMessage = {
  id: string;
  speaker: "occupant" | "proforna";
  body: string;
  createdAt?: string;
};

type LocalEdit = {
  id: string;
  body: string;
  roles: ChatRole[];
};

export function HomeProforna({
  place,
  float = null,
  size = null,
  minimized = false,
  overRail = false,
  onAssist,
  onMove,
  onResize,
  historyLabel = "History",
  width,
  roles = [],
  focusRoleId = null,
  careerRevision = 0,
  onReleaseRole,
  onAttachRole,
  onStorySaved,
}: {
  /** Closed, docked in the assistant panel, or popped out over the page. */
  place: "closed" | "docked" | "floating";
  /** Where the popped-out chat sits; null puts it at the bottom right. */
  float?: { x: number; y: number } | null;
  onAssist: (action: AssistantAction) => void;
  onMove: (point: { x: number; y: number }) => void;
  /** The popped-out chat's size once resized; null sizes it to the window. */
  size?: { width: number; height: number } | null;
  /** The popped-out chat is down to a bar at the bottom right. */
  minimized?: boolean;
  /** Docked chat lies over History's place in the center, following its size. */
  overRail?: boolean;
  onResize: (box: { x: number; y: number; width: number; height: number }) => void;
  /** The other side of the assistant panel's switch: "History" or "Updates". */
  historyLabel?: string;
  width?: number;
  roles?: ChatRole[];
  focusRoleId?: string | null;
  careerRevision?: number;
  onReleaseRole?: (id: string) => void;
  onAttachRole?: (role: ChatRole) => void;
  /** A story saved from the editor Chat opened, so the pages showing it can reload. */
  onStorySaved?: () => void;
}) {
  const open = place !== "closed";
  const floating = place === "floating";
  const floatBox = useFloatingBox(floating, float, size, onMove, onResize);
  const railBox = useRailBox(place === "docked" && overRail);
  const panelRef = useRef<HTMLElement>(null);
  useFullscreenChatFocus(panelRef, place === "docked" && !overRail);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("");
  const [allowRemote, setAllowRemote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [mentionOpen, setMentionOpen] = useState(false);
  const [catalog, setCatalog] = useState<ChatRole[]>([]);
  const [composerMode, setComposerMode] = useState<"ask" | "edit">("ask");
  const [notes, setNotes] = useState<Record<string, ChatRole[]>>({});
  const [edits, setEdits] = useState<Record<string, LocalEdit[]>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // The jobs with their achievements, read only once the owner asks about a story.
  const [storyRoles, setStoryRoles] = useState<WorkMapRole[] | null>(null);
  // Bumped after a save so the roles reload in place, keeping the editor mounted.
  const [storyReload, setStoryReload] = useState(0);
  const [storyOpen, setStoryOpen] = useState<{ roleId: string; achievementId: string } | null>(null);
  const asksAboutStory = messages.some((message) => message.speaker === "occupant" && mentionsStory(message.body));
  const picked = useRef(false);
  const sessionLoad = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const composerRef = useRef<ChatComposerInputHandle | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  const pinned = useRef(true);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [stickyRequest, setStickyRequest] = useState<{ text: string; partial: boolean } | null>(null);

  useEffect(() => {
    void loadSessions();
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setCatalog([]);
  }, [careerRevision]);

  useEffect(() => {
    if (!asksAboutStory) return;
    let live = true;
    void fetch("/api/work-map")
      .then(async (response) => (response.ok ? ((await response.json()) as { roles?: WorkMapRole[] }) : null))
      .then((body) => {
        if (live && body) setStoryRoles(body.roles ?? []);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [asksAboutStory, careerRevision, storyReload]);

  // A reload can drop the job or achievement the editor was opened on.
  useEffect(() => {
    if (!storyOpen || !storyRoles) return;
    const role = storyRoles.find((item) => item.id === storyOpen.roleId);
    if (!role?.achievementIds?.includes(storyOpen.achievementId)) setStoryOpen(null);
  }, [storyRoles, storyOpen]);

  useEffect(() => {
    if (picked.current || selectedId || sessions.length === 0) return;
    picked.current = true;
    void openSession(sessions[0].id);
  }, [sessions, selectedId]);

  useEffect(() => {
    if (!sessionsOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setSessionsOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sessionsOpen]);

  useEffect(() => {
    const scroller = threadRef.current?.parentElement;
    if (!open || !scroller || sessionsOpen) return;
    const read = () => syncThreadScroll(scroller, true);
    syncThreadScroll(scroller, false);
    scroller.addEventListener("scroll", read, { passive: true });
    return () => scroller.removeEventListener("scroll", read);
  }, [open, place, sessionsOpen, messages]);

  useEffect(() => {
    if (!open || sessionsOpen || !pinned.current) return;
    const scroller = threadRef.current?.parentElement;
    if (!scroller) return;
    scroller.scrollTop = scroller.scrollHeight;
  }, [open, place, messages, busy, sessionsOpen]);

  function syncThreadScroll(scroller: HTMLElement, fromUser: boolean) {
    const distance = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    const up = distance > 48;
    if (fromUser) pinned.current = !up;
    setScrolledUp((current) => (current === up ? current : up));
    const top = scroller.getBoundingClientRect().top + 1;
    const requests = [...scroller.querySelectorAll<HTMLElement>(".home-chat-request")];
    let current: HTMLElement | null = null;
    for (const request of requests) {
      if (request.getBoundingClientRect().top < top) current = request;
    }
    if (!current) {
      setStickyRequest((value) => (value === null ? value : null));
      return;
    }
    const bubble = current.querySelector(".astryx-chat-message-bubble");
    const text = bubble?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    if (!text) {
      setStickyRequest((value) => (value === null ? value : null));
      return;
    }
    const rect = (bubble ?? current).getBoundingClientRect();
    const next = { text, partial: rect.bottom > top - 8 };
    setStickyRequest((value) =>
      value && value.text === next.text && value.partial === next.partial ? value : next,
    );
  }

  function scrollToLatest() {
    const scroller = threadRef.current?.parentElement;
    if (!scroller) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    pinned.current = true;
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }

  async function loadSessions() {
    const response = await fetch("/api/command/sessions");
    if (!response.ok) return;
    const body = (await response.json()) as { sessions: SessionSummary[] };
    setSessions(body.sessions);
  }

  async function openSession(sessionId: string) {
    const load = ++sessionLoad.current;
    abortRef.current?.abort();
    picked.current = true;
    setSelectedId(sessionId);
    setStatus("");
    const response = await fetch(`/api/command/sessions/${sessionId}`);
    if (sessionLoad.current !== load) return;
    if (!response.ok) {
      setMessages([]);
      return;
    }
    const body = (await response.json()) as {
      session: SessionSummary;
      messages: SessionMessage[];
    };
    if (sessionLoad.current !== load) return;
    setMessages(body.messages);
  }

  function startNew() {
    sessionLoad.current += 1;
    picked.current = true;
    abortRef.current?.abort();
    setSelectedId(null);
    setMessages([]);
    setStatus("");
    setDraft("");
    setSessionsOpen(false);
    composerRef.current?.focus();
  }

  async function send(value: string) {
    const body = value.trim();
    if (busy || removing || !body) return;
    setSessionsOpen(false);
    const attached = roles;
    if (composerMode === "edit") {
      const id = `edit-${Date.now()}`;
      const key = selectedId ?? "new";
      setEdits((current) => ({
        ...current,
        [key]: [...(current[key] ?? []), { id, body, roles: attached }],
      }));
      setDraft("");
      setStatus("");
      return;
    }
    const abort = new AbortController();
    abortRef.current = abort;
    const generation = sessionLoad.current;
    const left = () => sessionLoad.current !== generation || abort.signal.aborted;
    setBusy(true);
    setStatus("");
    try {
      let sessionId = selectedId;
      if (!sessionId) {
        const opened = await fetch("/api/command/sessions", {
          method: "POST",
          signal: abort.signal,
        });
        if (left()) return;
        if (!opened.ok) {
          setDraft(body);
          setStatus("Could not start a conversation.");
          return;
        }
        const created = (await opened.json()) as { session: SessionSummary };
        if (left()) return;
        const createdId = created.session.id;
        sessionId = createdId;
        setSelectedId(createdId);
        setEdits((current) => {
          const pending = current.new;
          if (!pending?.length) return current;
          const next = { ...current };
          delete next.new;
          next[createdId] = [...(next[createdId] ?? []), ...pending];
          return next;
        });
      }
      const response = await fetch(`/api/command/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          body,
          roles: attached.map((role) => ({
            organization: role.organization,
            title: role.title,
            startDate: role.startDate,
            endDate: role.endDate,
            isCurrent: role.isCurrent,
          })),
          grant: { remoteModel: allowRemote },
        }),
        signal: abort.signal,
      });
      if (left()) return;
      if (response.status === 403) {
        setAllowRemote(false);
        setDraft(body);
        setStatus("This uses a cloud model. Confirm before sending.");
        return;
      }
      if (response.status === 409) {
        setDraft(body);
        setStatus("Docier is already using the model.");
        return;
      }
      if (!response.ok) {
        setDraft(body);
        setStatus("Connect a model in Settings before using chat.");
        return;
      }
      const thread = (await response.json()) as {
        session: SessionSummary;
        messages: SessionMessage[];
      };
      if (left()) return;
      setSessions((current) => {
        const rest = current.filter((session) => session.id !== thread.session.id);
        return [thread.session, ...rest];
      });
      setDraft("");
      setMessages(thread.messages);
      if (attached.length > 0) {
        const match = [...thread.messages].reverse().find((message) => message.speaker === "occupant" && message.body === body);
        if (match) setNotes((current) => ({ ...current, [match.id]: attached }));
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (left()) return;
      setDraft(body);
      setStatus("Could not reach Docier.");
    } finally {
      if (abortRef.current === abort) abortRef.current = null;
      setBusy(false);
    }
  }

  async function loadCatalog(): Promise<ChatRole[]> {
    if (catalog.length > 0) return catalog;
    const response = await fetch("/api/work-map");
    if (!response.ok) return [];
    const body = (await response.json()) as { roles?: ChatRole[] };
    const next = (body.roles ?? []).map((role) => ({
      id: role.id,
      organization: role.organization,
      title: role.title,
      startDate: role.startDate,
      endDate: role.endDate,
      isCurrent: role.isCurrent,
    }));
    setCatalog(next);
    return next;
  }

  async function openMention() {
    await loadCatalog();
    setMentionOpen((current) => !current);
  }

  async function attachFocused() {
    const list = await loadCatalog();
    const focused = focusRoleId ? list.find((role) => role.id === focusRoleId) : undefined;
    if (focused && !roles.some((role) => role.id === focused.id)) {
      onAttachRole?.(focused);
      setMentionOpen(false);
      return;
    }
    setMentionOpen(true);
  }

  function attachListed(role: ChatRole) {
    if (!roles.some((item) => item.id === role.id)) onAttachRole?.(role);
    setMentionOpen(false);
  }

  async function commitRename(id: string) {
    const current = sessions.find((session) => session.id === id);
    const next = renameDraft.trim();
    setRenamingId(null);
    if (!current || next === current.title) return;
    const response = await fetch(`/api/command/sessions/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: next }),
    });
    if (!response.ok) {
      setStatus("Could not rename that conversation.");
      return;
    }
    const body = (await response.json()) as { session: SessionSummary };
    setSessions((list) => list.map((session) => (session.id === id ? body.session : session)));
  }

  async function removeSession(id: string) {
    const selected = selectedIdRef.current === id;
    if (selected) {
      sessionLoad.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      setRemoving(true);
    }
    try {
      const response = await fetch(`/api/command/sessions/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setStatus("Could not remove that conversation.");
        return;
      }
      setSessions((list) => list.filter((session) => session.id !== id));
      if (selectedIdRef.current === id) {
        setSelectedId(null);
        setMessages([]);
        setStatus("");
        setBusy(false);
      }
    } finally {
      if (selected) setRemoving(false);
    }
  }

  function stop() {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
  }

  const title = sessions.find((session) => session.id === selectedId)?.title ?? "New";
  const localEdits = edits[selectedId ?? "new"] ?? [];
  const latestAssistantId = [...messages].reverse().find((message) => message.speaker === "proforna")?.id ?? null;

  async function copyReply(message: SessionMessage) {
    let copied = false;
    try {
      await navigator.clipboard.writeText(message.body);
      copied = true;
    } catch {
      const area = document.createElement("textarea");
      area.value = message.body;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.append(area);
      area.select();
      copied = document.execCommand("copy");
      area.remove();
    }
    if (!copied) {
      setStatus("Could not copy that reply.");
      return;
    }
    setStatus("");
    setCopiedId(message.id);
    window.setTimeout(() => {
      setCopiedId((current) => (current === message.id ? null : current));
    }, 1500);
  }

  return (
    <aside
      ref={panelRef}
      className={
        floating
          ? minimized
            ? "home-proforna is-open is-floating is-minimized"
            : "home-proforna is-open is-floating"
          : open
            ? overRail
              ? "home-proforna is-open is-over-rail"
              : "home-proforna is-open"
            : "home-proforna is-closed"
      }
      aria-label="Chat"
      role={floating ? "dialog" : undefined}
      inert={!open}
      hidden={!open}
      style={
        floating
          ? minimized
            ? undefined
            : floatBox.style
          : overRail
            ? (railBox ?? { visibility: "hidden" })
            : width
              ? { width }
              : undefined
      }
    >
      {open ? (
        <>
          {floating ? (
            <>
              <FloatingChatHead minimized={minimized} onAssist={onAssist} onGrab={floatBox.grab} />
              {minimized ? null : <FloatingEdges onResize={floatBox.resize} />}
            </>
          ) : (
            <AssistantPanelHead tab="chat" historyLabel={historyLabel} chatPopped={false} onAssist={onAssist} />
          )}
          <div className="home-chat-sessions">
            {sessionsOpen ? null : (
              <button
                type="button"
                className="home-chat-sessions-action"
                aria-label="Back to sessions"
                title="Back to sessions"
                onClick={() => setSessionsOpen(true)}
              >
                <Icon icon={ArrowLeft} size="sm" />
              </button>
            )}
            <button
              type="button"
              className="home-chat-sessions-btn"
              aria-haspopup="listbox"
              aria-expanded={sessionsOpen}
              aria-label="Conversations"
              onClick={() => setSessionsOpen((current) => !current)}
            >
              <span>{title}</span>
              <Icon className="home-chat-caret" icon={ChevronDown} size="xsm" />
            </button>
            <div className="home-chat-sessions-actions">
              <button
                type="button"
                className="home-chat-sessions-action"
                aria-label="New chat"
                title="New chat"
                onClick={startNew}
              >
                <Icon icon={Plus} size="sm" />
              </button>
            </div>
          </div>
          <ChatLayout
            className="home-chat"
            density="compact"
            scrollButton={null}
            emptyState={<p className="home-chat-empty">No conversations yet.</p>}
            composer={
              <ChatComposer
                value={draft}
                onChange={setDraft}
                onSubmit={(value) => void send(value)}
                onStop={stop}
                isStopShown={busy || removing}
                placeholder={composerMode === "ask" ? "Ask anything..." : "Describe your edit..."}
                drawer={
                  roles.length > 0 ? (
                    <ChatComposerDrawer count={roles.length} label="roles">
                      <div className="home-chat-chips">
                        {roles.map((role) => (
                          <button
                            key={role.id}
                            type="button"
                            className="home-chat-chip"
                            aria-label={`Remove ${roleContextLabel(role)} from this conversation`}
                            onClick={() => onReleaseRole?.(role.id)}
                          >
                            <span>{role.organization || role.title || "Untitled"}</span>
                            <span aria-hidden="true">×</span>
                          </button>
                        ))}
                      </div>
                    </ChatComposerDrawer>
                  ) : null
                }
                status={status ? { type: "warning", message: status } : undefined}
                headerContext={
                  <>
                    {mentionOpen ? (
                      <div className="home-chat-mention" role="listbox" aria-label="Roles">
                        {catalog.filter((role) => !roles.some((item) => item.id === role.id)).length === 0 ? (
                          <p>No roles to mention.</p>
                        ) : (
                          catalog
                            .filter((role) => !roles.some((item) => item.id === role.id))
                            .map((role) => (
                              <button
                                key={role.id}
                                type="button"
                                role="option"
                                onClick={() => attachListed(role)}
                              >
                                {roleContextLabel(role)}
                              </button>
                            ))
                        )}
                      </div>
                    ) : null}
                    {status.includes("cloud") ? (
                      <label className="home-chat-grant">
                        <input
                          type="checkbox"
                          checked={allowRemote}
                          onChange={(event) => setAllowRemote(event.target.checked)}
                        />
                        Vault gist may leave this machine
                      </label>
                    ) : null}
                  </>
                }
                headerActions={
                  <>
                    <Button
                      label="Mention"
                      variant="ghost"
                      size="sm"
                      icon={<Icon icon={AtSign} />}
                      isIconOnly
                      onClick={() => void openMention()}
                    />
                    <Button
                      label="Attach"
                      variant="ghost"
                      size="sm"
                      icon={<Icon icon={Paperclip} />}
                      isIconOnly
                      onClick={() => void attachFocused()}
                    />
                  </>
                }
                input={<ChatComposerInput handleRef={composerRef} />}
                footerActions={
                  <DropdownMenu
                    button={{
                      label: composerMode === "ask" ? "Ask" : "Edit",
                      variant: "ghost",
                      size: "sm",
                    }}
                    items={[
                      { label: "Ask", onClick: () => setComposerMode("ask") },
                      { label: "Edit", onClick: () => setComposerMode("edit") },
                    ]}
                  />
                }
              />
            }
          >
            {sessionsOpen ? (
              <div className="home-chat-session-list" role="listbox" aria-label="Sessions">
                <div className="home-chat-session-list-title">Sessions</div>
                <button
                  type="button"
                  className="home-chat-session-row"
                  role="option"
                  aria-selected={selectedId === null}
                  onClick={startNew}
                >
                  <span>New chat</span>
                </button>
                {sessions.map((session) => (
                  <div
                    key={session.id}
                    className="home-chat-session-row"
                    role="option"
                    aria-selected={session.id === selectedId}
                  >
                    {renamingId === session.id ? (
                      <input
                        aria-label={`Title for ${session.title}`}
                        value={renameDraft}
                        onChange={(event) => setRenameDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") void commitRename(session.id);
                          if (event.key === "Escape") setRenamingId(null);
                        }}
                        onBlur={() => void commitRename(session.id)}
                        autoFocus
                      />
                    ) : (
                      <button
                        type="button"
                        className="home-chat-session-open"
                        onClick={() => {
                          setSessionsOpen(false);
                          void openSession(session.id);
                        }}
                      >
                        <span>{session.title}</span>
                        <time dateTime={session.updatedAt}>{sessionWhen(session.updatedAt)}</time>
                      </button>
                    )}
                    <button
                      type="button"
                      className="home-chat-session-action"
                      aria-label={`Rename ${session.title}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setRenamingId(session.id);
                        setRenameDraft(session.title);
                      }}
                    >
                      <Icon icon={Pencil} size="xsm" />
                    </button>
                    <button
                      type="button"
                      className="home-chat-session-action"
                      aria-label={`Remove ${session.title}`}
                      onClick={() => void removeSession(session.id)}
                    >
                      <Icon icon={Trash2} size="xsm" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <>
            {localEdits.length > 0 ? (
              <div className="home-chat-edits">
                <p className="home-chat-edits-label">Edits on this screen</p>
                <ul>
                  {localEdits.map((edit) => (
                    <li key={edit.id}>
                      <p>{edit.body}</p>
                      {edit.roles.length ? (
                        <p className="home-chat-context">{contextLine(edit.roles)}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {messages.length > 0 || busy ? (
              <div className="home-chat-thread" ref={threadRef}>
              {stickyRequest ? (
                <div
                  className={stickyRequest.partial ? "home-chat-sticky is-partial" : "home-chat-sticky"}
                  aria-hidden="true"
                >
                  <p>{stickyRequest.text}</p>
                </div>
              ) : null}
              <ChatMessageList>
                {messages.map((message) => {
                  const assistant = message.speaker === "proforna";
                  const when = message.createdAt ? messageWhen(message.createdAt) : null;
                  return (
                    <ChatMessage
                      key={message.id}
                      className={
                        assistant
                          ? `home-chat-response${message.id === latestAssistantId ? " is-latest" : ""}`
                          : "home-chat-request"
                      }
                      sender={assistant ? "assistant" : "user"}
                    >
                      {assistant ? (
                        <Markdown density="compact">{chatReply(message.body)}</Markdown>
                      ) : (
                        <ChatMessageBubble>{message.body}</ChatMessageBubble>
                      )}
                      {!assistant && storyRoles ? <StoryOffers text={message.body} roles={storyRoles} onOpen={setStoryOpen} /> : null}
                      {!assistant && notes[message.id]?.length ? (
                        <p className="home-chat-context">{contextLine(notes[message.id])}</p>
                      ) : null}
                      {assistant || when ? (
                        <div className="home-chat-footer">
                          {assistant ? (
                            <button
                              type="button"
                              className="home-chat-action"
                              aria-label={copiedId === message.id ? "Copied" : "Copy"}
                              onClick={() => void copyReply(message)}
                            >
                              <Icon icon={copiedId === message.id ? Check : Copy} size="xsm" />
                            </button>
                          ) : null}
                          {when ? (
                            <time className="home-chat-detail" dateTime={message.createdAt} title={when.full}>
                              <span className="home-chat-detail-short">{when.short}</span>
                              <span className="home-chat-detail-full">{when.full}</span>
                            </time>
                          ) : null}
                        </div>
                      ) : null}
                    </ChatMessage>
                  );
                })}
                {busy ? (
                  <p className="home-chat-progress">
                    Working
                    <span className="home-chat-ellipsis" aria-hidden="true" />
                  </p>
                ) : null}
              </ChatMessageList>
              {scrolledUp ? (
                <button
                  type="button"
                  className="home-chat-scroll-down"
                  aria-label="Scroll to latest"
                  onClick={scrollToLatest}
                >
                  <Icon icon={ChevronDown} size="sm" />
                </button>
              ) : null}
              </div>
            ) : null}
              </>
            )}
          </ChatLayout>
        </>
      ) : null}
      {storyOpen && storyRoles?.some((role) => role.id === storyOpen.roleId && role.achievementIds?.includes(storyOpen.achievementId)) ? (
        <AchievementPopout
          role={storyRoles.find((role) => role.id === storyOpen.roleId)!}
          roles={storyRoles}
          achievementId={storyOpen.achievementId}
          onClose={() => setStoryOpen(null)}
          onSaved={() => {
            setStoryReload((n) => n + 1);
            onStorySaved?.();
          }}
          openStory
        />
      ) : null}
    </aside>
  );
}

/**
 * Below the owner's message: the achievements it seems to be about, each with a
 * button to open its story editor. Chat drafts nothing; matching is done here,
 * and nothing is shown when there is no match.
 */
export function StoryOffers({
  text,
  roles,
  onOpen,
}: {
  text: string;
  roles: WorkMapRole[];
  onOpen: (match: { roleId: string; achievementId: string }) => void;
}) {
  const matches = matchStoryRequest(text, roles);
  if (matches.length === 0) return null;
  return (
    <div className="home-chat-story-offers">
      {matches.map((match) => (
        <Button
          key={`${match.roleId}:${match.achievementId}`}
          variant="secondary"
          size="sm"
          label={`Open story editor: ${match.label}`}
          onClick={() => onOpen(match)}
        />
      ))}
    </div>
  );
}

const FLOAT_MARGIN = 24;

type Box = { left: number; top: number; width: number; height: number; clipPath?: string; visibility?: "hidden" };

/**
 * Where History sits in the center, followed frame by frame while docked chat
 * lies over it: the page can scroll, resize, or swap a role's History for the
 * story's Updates, and chat keeps to the same place.
 */
function useRailBox(active: boolean): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    if (!active) {
      setBox(null);
      return;
    }
    let frame = 0;
    let last = "";
    const read = () => {
      const rail = document.querySelector<HTMLElement>(".home-story-recent");
      const rect = rail?.getBoundingClientRect();
      // When History sits below the main card's content, it scrolls inside the
      // center card; chat is cut off at that card's edges the way History is.
      const frameRect = rail?.closest(".home-center")?.getBoundingClientRect();
      let next: Box | null = null;
      if (rect && rect.width > 0 && rect.height > 0) {
        next = { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) };
        if (frameRect) {
          const above = Math.max(0, Math.round(frameRect.top - rect.top));
          const below = Math.max(0, Math.round(rect.bottom - frameRect.bottom));
          if (above + below >= next.height) next.visibility = "hidden";
          else if (above || below) next.clipPath = `inset(${above}px 0 ${below}px 0)`;
        }
      }
      const key = next ? `${next.left},${next.top},${next.width},${next.height},${next.clipPath ?? ""},${next.visibility ?? ""}` : "";
      if (key !== last) {
        last = key;
        setBox(next);
      }
      frame = window.requestAnimationFrame(read);
    };
    read();
    return () => window.cancelAnimationFrame(frame);
  }, [active]);
  return box;
}

type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const EDGES: Edge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

/** Thin strips on the popped-out chat's edges and corners that resize it. */
function FloatingEdges({ onResize }: { onResize: (edge: Edge, event: React.PointerEvent<HTMLDivElement>) => void }) {
  return (
    <>
      {EDGES.map((edge) => (
        <div key={edge} className={`assistant-edge is-${edge}`} aria-hidden="true" onPointerDown={(event) => onResize(edge, event)} />
      ))}
    </>
  );
}

/**
 * Where the popped-out chat sits and how big it is, kept on screen. It starts
 * at the bottom right, sized to the window; dragging its top moves it and
 * dragging an edge resizes it. Phones show it full screen (CSS).
 */
export function useFloatingBox(
  active: boolean,
  savedAt: { x: number; y: number } | null,
  savedSize: { width: number; height: number } | null,
  onMove: (point: { x: number; y: number }) => void,
  onResize: (box: { x: number; y: number; width: number; height: number }) => void,
) {
  const [screen, setScreen] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [live, setLive] = useState<{ x: number; y: number; width: number; height: number } | null>(null);

  useEffect(() => {
    if (!active) return;
    const onWindow = () => setScreen({ width: window.innerWidth, height: window.innerHeight });
    // The window may have changed size while chat was docked or closed: start from its size now.
    onWindow();
    window.addEventListener("resize", onWindow);
    return () => window.removeEventListener("resize", onWindow);
  }, [active]);

  const size = floatSize(live ?? savedSize, screen);
  const start = live ?? savedAt ?? {
    x: screen.width - size.width - FLOAT_MARGIN,
    y: screen.height - size.height - FLOAT_MARGIN,
  };
  const at = clampFloat(start, size, screen);

  function follow(
    event: React.PointerEvent<HTMLDivElement>,
    next: (dx: number, dy: number) => { x: number; y: number; width: number; height: number },
    done: (box: { x: number; y: number; width: number; height: number }) => void,
  ) {
    if (event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const from = { x: event.clientX, y: event.clientY };
    let last = { ...at, ...size };
    const move = (pointer: PointerEvent) => {
      last = next(pointer.clientX - from.x, pointer.clientY - from.y);
      setLive(last);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      setLive(null);
      done(last);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }

  function grab(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    follow(
      event,
      (dx, dy) => ({ ...clampFloat({ x: at.x + dx, y: at.y + dy }, size, screen), ...size }),
      (box) => onMove({ x: box.x, y: box.y }),
    );
  }

  function resize(edge: Edge, event: React.PointerEvent<HTMLDivElement>) {
    follow(
      event,
      (dx, dy) => {
        // The edge being dragged moves; the opposite one stays put.
        const right = at.x + size.width;
        const bottom = at.y + size.height;
        const wanted = {
          width: edge.includes("e") ? size.width + dx : edge.includes("w") ? size.width - dx : size.width,
          height: edge.includes("s") ? size.height + dy : edge.includes("n") ? size.height - dy : size.height,
        };
        // Keep the fixed edges inside the window too.
        const room = {
          width: edge.includes("w") ? right - 8 : screen.width - 8 - at.x,
          height: edge.includes("n") ? bottom - 8 : screen.height - 8 - at.y,
        };
        const fitted = floatSize(
          { width: Math.min(wanted.width, room.width), height: Math.min(wanted.height, room.height) },
          screen,
        );
        return {
          x: edge.includes("w") ? right - fitted.width : at.x,
          y: edge.includes("n") ? bottom - fitted.height : at.y,
          ...fitted,
        };
      },
      onResize,
    );
  }

  return {
    style: { left: at.x, top: at.y, width: size.width, height: size.height },
    grab,
    resize,
  };
}

function sessionWhen(iso: string): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "";
  const now = new Date();
  if (then.toDateString() === now.toDateString()) {
    return then.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return then.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function messageWhen(iso: string): { short: string; full: string } | null {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return null;
  const full = then.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const elapsed = Date.now() - then.getTime();
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  let short = full;
  if (elapsed < minute) short = "now";
  else if (elapsed < hour) short = `${Math.floor(elapsed / minute)}m`;
  else if (elapsed < day) short = `${Math.floor(elapsed / hour)}h`;
  else short = then.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return { short, full };
}

const PROTECTED_REPLY = /```[\s\S]*?(?:```|$)|`[^`\n]*`|!\[[^\]]*\]\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)|\[[^\]]*\]\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)|\[[^\]]*\]\[[^\]]*\]|https?:\/\/[^\s<>)]+|<https?:\/\/[^>\s]+>/g;

function chatReply(body: string): string {
  let result = "";
  let cursor = 0;
  for (const match of body.matchAll(PROTECTED_REPLY)) {
    const index = match.index ?? 0;
    result += softenNumberHyphens(body.slice(cursor, index));
    result += match[0];
    cursor = index + match[0].length;
  }
  return result + softenNumberHyphens(body.slice(cursor));
}

function softenNumberHyphens(text: string): string {
  return text.replace(/(\d)-(\d)/g, "$1\u2011$2");
}

function roleContextLabel(role: ChatRole): string {
  const name = role.organization || role.title || "Untitled";
  const title = role.organization && role.title ? role.title : "";
  const period = formatHistoryPeriod(role.startDate, role.endDate, role.isCurrent);
  return [name, title, period].filter(Boolean).join(", ");
}

function contextLine(attached: ChatRole[]): string {
  const names = attached.map((role) => role.organization || role.title || "Untitled");
  const lead = names.slice(0, 3).join(", ");
  const rest = names.length > 3 ? ` and ${names.length - 3} more` : "";
  return attached.length === 1 ? `About 1 role: ${lead}` : `About ${attached.length} roles: ${lead}${rest}`;
}
