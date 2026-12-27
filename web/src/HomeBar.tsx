import { useHomePanelsShown } from "./home-panels-store";
import { HomeLayoutMenu } from "./HomeLayoutMenu";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { publishCareerPage } from "./publish-page";
import { photosLeftOutNote } from "@core/career-page";
import { Divider } from "@astryxdesign/core/Divider";
import { TextInput } from "@astryxdesign/core/TextInput";
import type { OccupantNoticeHref } from "@core/notices";
import type { RelayStatus } from "@core/projection";
import { normalizeSlug, publicationLink, type WorkMapPublicationSettings } from "@core/work-map";
import { HOME_NAV_ID, Icon } from "./HomeNav";
import { AssistantToggle } from "./AssistantPanel";
import { chatShowing, type AssistantAction, type AssistantState } from "@core/assistant-panel";
import { openExportBackup } from "./backup-age";
import { useRequestsWaiting, type RequestsTab } from "./Requests";
import { BarPillMenu } from "./BarPillMenu";
import type { CareerHistorySectionKey } from "@core/career-history";
import { ArrowLeft, ArrowRight, ChevronDown, Menu as MenuIcon, MessageSquareText, Plus, Share2 } from "lucide-react";
import { AccessMenuSection, openAccess } from "./Access";
import mark from "./branding/docier-mark.svg";
import { readPreviewPlacement } from "./preview-placement";
import { announceRelayChange, useRelayStatus } from "./relay-status";
import { WindowControls, startWindowDrag } from "./WindowBar";
import { DEFAULT_HOME_LAYOUT, HOME_PANELS, HOME_PANEL_NAMES } from "@core/home-panels";
import { closedPanels, sameLayout, setFill, showPanel } from "@core/workspace-layout";
import { newGroupId, useHomeLayout } from "./home-panels-store";

export type HomeBioMode = "browse" | "preview" | "share";

export function HomeBar({
  name,
  menuExpanded,
  menuLabel,
  onMenu,
  onSettings,
  onTour,
  onRestore,
  onSearch,
  onAssist,
  onRequests,
  onAdd,
  addRequest = 0,
  layoutControls = false,
  assistant,
  bioMode,
  onBioMode,
  onPreview,
  previewOpen = false,
  onExitPreview,
  notice = "",
  relayRequest = 0,
  revision = 0,
  hasCareer = true,
}: {
  name: string;
  /** With no jobs or schools there's nothing to show, so Publish doesn't lead. */
  hasCareer?: boolean;
  menuExpanded: boolean;
  menuLabel?: string;
  onMenu: () => void;
  onSettings: (section?: "profile" | "publication") => void;
  /** Starts the tour of Home again. */
  onTour?: () => void;
  /** Opens the dialog that puts a backup back. */
  onRestore: () => void;
  onSearch: () => void;
  /** The assistant panel button. */
  onAssist?: (action: AssistantAction) => void;
  /** Opens the full Requests dialog on a tab, optionally on one request. */
  onRequests?: (tab: RequestsTab, id?: string) => void;
  /** Starts adding a job, internship or school. */
  onAdd?: (kind: CareerHistorySectionKey) => void;
  /** Goes up by one each time something outside the bar asks to open the Add menu. */
  addRequest?: number;
  /** Home's workspace controls: the bottom strip toggle and the Layout menu. */
  layoutControls?: boolean;
  assistant?: AssistantState;
  bioMode: HomeBioMode;
  onBioMode: (mode: HomeBioMode) => void;
  onPreview: (where: "here" | "window") => void;
  previewOpen?: boolean;
  onExitPreview?: () => void;
  notice?: string;
  /** Goes up by one each time something outside the bar asks to open the Relay menu. */
  relayRequest?: number;
  revision?: number;
}) {
  const panelsShown = useHomePanelsShown();
  const [menu, setMenu] = useState<BarMenu | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publication, setPublication] = useState<PublicationDraft | null>(null);
  const [slugDraft, setSlugDraft] = useState("");
  const [visibilityNote, setVisibilityNote] = useState("");
  const [visibilityBusy, setVisibilityBusy] = useState(false);
  const [publishNote, setPublishNote] = useState("");
  const [relayOrigin, setRelayOrigin] = useState<string | null>(null);
  const [linkNote, setLinkNote] = useState("");
  const [copiedUrl, setCopiedUrl] = useState("");
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const [settingsFailed, setSettingsFailed] = useState(false);
  const [settingsLoad, setSettingsLoad] = useState(0);
  const [heldPrivate, setHeldPrivate] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const menuTrigger = useRef<HTMLElement | null>(null);
  const shownMenu = useRef<typeof menu>(null);
  const root = useRef<HTMLDivElement>(null);
  const publicationRef = useRef(publication);
  const slugDraftRef = useRef(slugDraft);
  const publicationBusyRef = useRef(false);
  const settingsGeneration = useRef(0);
  const menuRef = useRef(menu);
  const { layout: homeLayout, change: changeHomeLayout } = useHomeLayout();
  publicationRef.current = publication;
  slugDraftRef.current = slugDraft;
  const relay = useRelayStatus(revision);
  const relayState = relay?.state;
  const showPublish =
    !heldPrivate &&
    (relayState === "unpublished" || relayState === "changed" || relayState === "current");
  const publishLead =
    hasCareer && (relayState === "unpublished" || (relayState === "changed" && (relay?.changes.length ?? 0) > 0));
  const publishPlan = describePublish(relay);
  const planId = useId();
  const visibilityId = useId();
  const previewPlacement = readPreviewPlacement();

  // Opening a menu moves focus into it; closing it gives focus back to the
  // button that opened it, unless the person already moved on elsewhere.
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const was = shownMenu.current;
    shownMenu.current = menu;
    if (menu && menu !== was) {
      const active = document.activeElement;
      // The status bar's Relay box opens the Relay menu from outside the bar; it gets focus back too.
      const opener =
        active instanceof HTMLElement &&
        ((bar.contains(active) && active.getAttribute("aria-expanded") !== null) ||
          (menu === "relay" && active.matches("[data-relay-toggle]")));
      menuTrigger.current = opener ? active : bar.querySelector<HTMLElement>('[aria-expanded="true"]');
      requestAnimationFrame(() => {
        const panel = bar.querySelector<HTMLElement>('[role="menu"], .home-sync-settings');
        const first =
          panel?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])') ??
          panel?.querySelector<HTMLElement>("button:not([disabled]), input:not([disabled]), a[href]");
        first?.focus();
      });
      return;
    }
    if (!menu && was) {
      const active = document.activeElement;
      const lost = !active || active === document.body || bar.contains(active);
      if (lost && menuTrigger.current?.isConnected) menuTrigger.current.focus();
      menuTrigger.current = null;
    }
  }, [menu]);

  function moveInMenu(event: ReactKeyboardEvent<HTMLElement>) {
    // A menu that moves its own focus (the Layout menu) has handled the key already.
    if (event.defaultPrevented || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const target = event.target as HTMLElement;
    const list = target.closest<HTMLElement>('[role="menu"]');
    if (!list) return;
    const items = [...list.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')];
    if (items.length === 0) return;
    event.preventDefault();
    const at = items.indexOf(target);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (Math.max(at, 0) + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  }

  useEffect(() => {
    if (!publishNote) return;
    const timer = window.setTimeout(() => setPublishNote(""), 8000);
    return () => window.clearTimeout(timer);
  }, [publishNote]);

  useEffect(() => {
    if (relay && relay.state !== "private") setHeldPrivate(false);
  }, [relay]);

  useEffect(() => {
    // The status bar's Relay box opens and closes the Relay menu.
    if (relayRequest > 0) setMenu((current) => (current === "relay" ? null : "relay"));
  }, [relayRequest]);

  useEffect(() => {
    if (menu === "publish" && !showPublish) setMenu(null);
  }, [menu, showPublish]);

  useEffect(() => {
    if (menu !== "relay") return;
    const generation = settingsGeneration.current;
    let cancel = false;
    setSettingsReady(false);
    setSettingsFailed(false);
    setVisibilityNote("");
    setLinkNote("");
    setCopiedUrl("");
    setVisibilityOpen(false);
    void fetch("/api/work-map/settings")
      .then(async (response) => {
        if (!response.ok) throw new Error("load");
        const body = (await response.json()) as {
          settings?: WorkMapPublicationSettings;
          updatedAt?: string | null;
          relayOrigin?: string | null;
        };
        if (cancel || settingsGeneration.current !== generation || !body.settings) return;
        setRelayOrigin(body.relayOrigin ?? null);
        const next = { settings: body.settings, updatedAt: body.updatedAt ?? null };
        publicationRef.current = next;
        slugDraftRef.current = body.settings.slug;
        setPublication(next);
        setSlugDraft(body.settings.slug);
        setSettingsReady(true);
      })
      .catch(() => {
        if (cancel || settingsGeneration.current !== generation) return;
        setSettingsFailed(true);
        setVisibilityNote("Could not load the Relay settings.");
      });
    return () => {
      cancel = true;
    };
  }, [menu, settingsLoad]);

  useEffect(() => {
    if (!menu) return;
    function onPointer(event: MouseEvent) {
      const target = event.target as Node;
      // The status bar's Relay box toggles the menu itself.
      if (target instanceof Element && target.closest("[data-relay-toggle]")) return;
      // The whole bar counts: the window menus sit at its start.
      const insideBar = barRef.current?.contains(target) || root.current?.contains(target);
      const insideSearch = searchRef.current?.contains(target);
      if (!insideBar && !insideSearch) setMenu(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // Taken here, so a panel filling Home stays filled.
      event.preventDefault();
      setMenu(null);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  function publishFailure(code: string | undefined) {
    if (code === "slug-required") {
      return "Save a page address in Publication settings before publishing.";
    }
    if (code === "sections-required") {
      return "Choose at least one section in publication settings before publishing.";
    }
    if (code === "private-not-publishable") {
      return "A private Work Map cannot be published.";
    }
    if (code === "photos-too-large" || code === "too-large") {
      return "Too many photos to publish at once. Make some role photos private, or take some tools off your career page.";
    }
    if (code === "photos-invalid") {
      return "The photos couldn't be prepared. Try publishing again.";
    }
    return code ?? "The Work Map could not be published.";
  }

  async function confirmPublish() {
    if (publishing || publicationBusyRef.current) return;
    setPublishing(true);
    setPublishNote("");
    setMenu(null);
    try {
      const response = await publishCareerPage();
      if (response.ok) {
        const published = (await response.json().catch(() => ({}))) as { photosLeftOut?: string[] };
        setPublishNote(
          [
            "Published this Work Map snapshot to the public link. Private edits stay local until you publish an update.",
            photosLeftOutNote(published.photosLeftOut ?? []),
          ]
            .filter(Boolean)
            .join(" "),
        );
        announceRelayChange();
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      setPublishNote(publishFailure(body.error));
    } catch {
      setPublishNote("The Work Map could not be published.");
    } finally {
      setPublishing(false);
    }
  }

  async function saveSettings(next: WorkMapPublicationSettings, failure: string) {
    const current = publicationRef.current;
    if (!current || publicationBusyRef.current) return;
    settingsGeneration.current += 1;
    publicationBusyRef.current = true;
    setVisibilityBusy(true);
    setVisibilityNote("");
    try {
      const response = await fetch("/api/work-map/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...next, updatedAt: current.updatedAt }),
      });
      if (response.status === 409) {
        setVisibilityNote("Publication settings changed. Open this again.");
        return;
      }
      if (!response.ok) {
        setVisibilityNote(failure);
        return;
      }
      const body = (await response.json()) as {
        settings?: WorkMapPublicationSettings;
        updatedAt?: string | null;
      };
      if (body.settings) {
        settingsGeneration.current += 1;
        const saved = { settings: body.settings, updatedAt: body.updatedAt ?? null };
        publicationRef.current = saved;
        slugDraftRef.current = body.settings.slug;
        setPublication(saved);
        setSlugDraft(body.settings.slug);
        setHeldPrivate(body.settings.visibility === "private");
        setSettingsReady(true);
      }
      announceRelayChange();
    } catch {
      setVisibilityNote(failure);
    } finally {
      publicationBusyRef.current = false;
      setVisibilityBusy(false);
    }
  }

  async function commitSlug() {
    const current = publicationRef.current;
    if (!current || publicationBusyRef.current) return;
    const slug = normalizeSlug(slugDraftRef.current);
    if (!slug) {
      slugDraftRef.current = current.settings.slug;
      setSlugDraft(current.settings.slug);
      setVisibilityNote("A page address is required.");
      return;
    }
    if (slug === current.settings.slug) {
      if (slugDraftRef.current !== slug) {
        slugDraftRef.current = slug;
        setSlugDraft(slug);
      }
      return;
    }
    await saveSettings({ ...current.settings, slug }, "Could not save the page address.");
  }

  async function chooseVisibility(value: WorkMapPublicationSettings["visibility"]) {
    const current = publicationRef.current;
    if (!current || publicationBusyRef.current || current.settings.visibility === value) return;
    await saveSettings({ ...current.settings, visibility: value }, "Could not save visibility.");
  }

  const link = publication
    ? publicationLink({
        origin: relayOrigin,
        slug: publication.settings.slug,
        visibility: publication.settings.visibility,
      })
    : null;
  const visibilityLabel =
    VISIBILITY_OPTIONS.find((option) => option.value === publication?.settings.visibility)?.short ?? "";

  async function copyLink() {
    if (!link?.ok) return;
    const url = link.url;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      setLinkNote("");
    } catch {
      setCopiedUrl("");
      setLinkNote("Could not copy the link. Select it and copy instead.");
    }
  }

  async function withdrawPublication(id: string) {
    if (withdrawing) return;
    setWithdrawing(true);
    setVisibilityNote("");
    try {
      const response = await fetch(`/api/projections/${id}/revoke`, { method: "POST" });
      if (!response.ok) {
        setVisibilityNote("The snapshot is still on the Relay.");
        return;
      }
      setVisibilityNote("The snapshot was taken off the Relay.");
      announceRelayChange();
    } catch {
      setVisibilityNote("The snapshot is still on the Relay.");
    } finally {
      setWithdrawing(false);
    }
  }

  const commitSlugRef = useRef(commitSlug);
  commitSlugRef.current = commitSlug;

  useEffect(() => {
    const previous = menuRef.current;
    menuRef.current = menu;
    if (previous === "relay" && menu !== "relay") void commitSlugRef.current();
  }, [menu]);

  function publishMenu() {
    return (
      <div className="home-pub-menu is-publish" role="menu" aria-label="Publish">
        {publishPlan ? (
          <div className="home-pub-plan" id={planId}>
            <p>{publishPlan.lead}</p>
            {publishPlan.lines.length > 0 ? (
              <ul>
                {publishPlan.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <button
          type="button"
          role="menuitem"
          aria-describedby={publishPlan ? planId : undefined}
          disabled={publishing || visibilityBusy}
          onClick={() => void confirmPublish()}
        >
          Confirm publish
        </button>
        <button type="button" role="menuitem" onClick={() => setMenu(null)}>
          Cancel
        </button>
      </div>
    );
  }

  // The window menus, as a desktop program has them. Each runs something the bar can already do.
  // Home's closed panels come back from View, and Reset puts every panel back as Home starts.
  const panelItems: AppMenuItem[] = [
    ...closedPanels(homeLayout, HOME_PANELS).map((id) => ({
      label: `Show ${HOME_PANEL_NAMES[id]}`,
      run: () => changeHomeLayout((layout) => showPanel(layout, id, DEFAULT_HOME_LAYOUT, newGroupId), `Showed ${HOME_PANEL_NAMES[id]}`),
    })),
    // Fit to content (the default) or Fill the column; the item names what it would switch to.
    homeLayout.fill
      ? { label: "Fit panels to their content", run: () => changeHomeLayout((layout) => setFill(layout, false), "Panels fit their content") }
      : { label: "Fill each column", run: () => changeHomeLayout((layout) => setFill(layout, true), "Panels fill each column") },
    ...(sameLayout(homeLayout, DEFAULT_HOME_LAYOUT) ? [] : [{ label: "Reset Home's panels", run: () => changeHomeLayout(() => DEFAULT_HOME_LAYOUT, "Reset Home's panels") }]),
  ];

  const appMenuItems: AppMenu[] = [
    {
      id: "app:career",
      label: "Career",
      items: [
        { label: "Search…", keys: shortcutLabel(), run: onSearch },
        ...(onRequests ? [{ label: "New request…", run: () => onRequests("new") }] : []),
        { label: "Settings", run: () => onSettings() },
        "separator",
        { label: "Export backup", run: openExportBackup },
        { label: "Restore backup…", run: onRestore },
      ],
    },
    {
      id: "app:view",
      label: "View",
      items: [
        { label: menuExpanded ? "Hide the side menu" : "Show the side menu", run: onMenu },
        ...(onAssist && assistant
          ? [{ label: assistant.open ? "Hide the assistant panel" : "Show the assistant panel", run: () => onAssist("togglePanel") }]
          : []),
        "separator" as const,
        previewOpen || bioMode === "preview"
          ? { label: "Exit preview", run: () => (previewOpen ? onExitPreview?.() : onBioMode("browse")) }
          : {
              label: "Preview your career page",
              run: () => {
                const placement = readPreviewPlacement();
                if (placement === "ask") setMenu("preview");
                else onPreview(placement);
              },
            },
        ...(panelItems.length > 0 ? ["separator" as const, ...panelItems] : []),
      ],
    },
    {
      id: "app:publish",
      label: "Publish",
      items: [
        ...(showPublish ? [{ label: "Publish…", run: () => setMenu("publish") }] : []),
        { label: "Relay and public link…", run: () => setMenu("relay") },
        { label: "Publication settings", run: () => onSettings("publication") },
      ],
    },
    ...(onTour ? [{ id: "app:help" as const, label: "Help", items: [{ label: "Take the tour", run: onTour }] }] : []),
  ];

  return (
    <header className="home-bar is-desktop" ref={barRef} onKeyDown={moveInMenu} onMouseDown={startWindowDrag}>
      <div className="home-bar-start">
        <img className="home-bar-mark" src={mark} alt="" />
        {/* The side panel's button sits above the panel it folds, next to the logo. */}
        <button
          type="button"
          className="home-menu-btn"
          data-tour="menu"
          aria-label={
            menuLabel ?? (menuExpanded ? "Collapse menu" : "Expand menu")
          }
          title={menuLabel ?? (menuExpanded ? "Collapse menu" : "Expand menu")}
          aria-expanded={menuLabel ? undefined : menuExpanded}
          aria-controls={menuLabel ? undefined : HOME_NAV_ID}
          onClick={onMenu}
        >
          <Icon name={menuExpanded ? "rail" : "railOff"} />
        </button>
        <AppMenus
          open={menu}
          onOpen={setMenu}
          items={appMenuItems}
        />
      </div>
      <div className="home-bar-search" ref={searchRef}>
        <button type="button" className="home-bar-nav" aria-label="Go back" title="Go back (Alt+Left)" onClick={() => window.history.back()}>
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <button type="button" className="home-bar-nav" aria-label="Go forward" title="Go forward (Alt+Right)" onClick={() => window.history.forward()}>
          <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        {/* Search with chat joined onto its end, one piece, as in a code editor's title bar. */}
        <div className={`home-command${onAssist && assistant ? " has-chat" : ""}`}>
          <button
            type="button"
            className="home-search-pill"
            aria-label="Search"
            onClick={onSearch}
          >
            <Icon name="search" />
            <span>Search</span>
            <kbd>{shortcutLabel()}</kbd>
          </button>
          {onAssist && assistant ? (
            <div className="home-command-chat">
              <button
                type="button"
                className="home-command-btn"
                aria-label={chatShowing(assistant) ? "Close chat" : "Open chat"}
                title={chatShowing(assistant) ? "Close chat" : "Open chat"}
                aria-pressed={chatShowing(assistant)}
                onClick={() => {
                  setMenu(null);
                  onAssist(chatShowing(assistant) ? "closeChat" : "openChat");
                }}
              >
                <MessageSquareText size={15} strokeWidth={1.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="home-command-btn is-caret"
                aria-label="Chat options"
                title="Chat options"
                aria-haspopup="menu"
                aria-expanded={menu === "chat"}
                onClick={() => setMenu((current) => (current === "chat" ? null : "chat"))}
              >
                <ChevronDown size={13} strokeWidth={1.6} aria-hidden="true" />
              </button>
              {menu === "chat" ? (
                <div className="home-appmenu-list home-command-menu" role="menu" aria-label="Chat">
                  {[
                    { label: "Chat in the side panel", action: "dock" as const },
                    { label: "Chat in its own window", action: "popOut" as const },
                    ...(chatShowing(assistant) ? [{ label: "Close chat", action: "closeChat" as const }] : []),
                  ].map((item) => (
                    <button
                      key={item.action}
                      type="button"
                      className="home-appmenu-item"
                      role="menuitem"
                      onClick={() => {
                        setMenu(null);
                        onAssist(item.action);
                      }}
                    >
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="home-search-icon"
          aria-label="Search"
          title="Search"
          onClick={onSearch}
        >
          <Icon name="search" />
        </button>
        {previewOpen || bioMode === "preview" ? (
          <button
            type="button"
            className="home-sync-ghost"
            onClick={() => {
              if (previewOpen) onExitPreview?.();
              else onBioMode("browse");
              setMenu(null);
            }}
          >
            Exit preview
          </button>
        ) : null}
        {/* Add, then Requests, right beside the search box. Both open to the right. */}
        {onAdd ? <AddMenu onAdd={onAdd} openRequest={addRequest} /> : null}
        {onRequests ? <RequestsMenu onRequests={(tab) => onRequests(tab)} /> : null}
        {/* The Relay's menus open from the status bar's Relay box; this holds them above it. */}
        <div className={`home-sync is-${relayState ?? "unknown"} is-from-status`}>
          {menu === "relay" ? (
            <div className="home-pub-menu home-sync-menu home-sync-settings">
              <div className="home-pub-plan">
                <p>{relayLead(relay, publishPlan)}</p>
                {relay?.state === "private" && relay.projectionId ? (
                  <button
                    type="button"
                    disabled={withdrawing}
                    onClick={() => {
                      if (relay.state === "private" && relay.projectionId) {
                        void withdrawPublication(relay.projectionId);
                      }
                    }}
                  >
                    Take it off the Relay
                  </button>
                ) : null}
                {publishPlan && publishPlan.lines.length > 0 ? (
                  <ul>
                    {publishPlan.lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
              {showPublish ? (
                <div className="home-sync-preview" role="group" aria-label="Publish">
                  <button
                    type="button"
                    className={publishLead ? "home-sync-send is-lead" : "home-sync-send"}
                    onClick={() => setMenu("publish")}
                  >
                    Publish…
                  </button>
                </div>
              ) : null}
              {bioMode !== "preview" && !previewOpen ? (
                // Preview lives here and in the View menu, not on the bar.
                <div className="home-sync-preview" role="group" aria-label="Preview">
                  {previewPlacement === "ask" ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onPreview("here");
                          setMenu(null);
                        }}
                      >
                        Preview in this window
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onPreview("window");
                          setMenu(null);
                        }}
                      >
                        Preview in a new window
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onPreview(previewPlacement);
                        setMenu(null);
                      }}
                    >
                      Preview
                    </button>
                  )}
                </div>
              ) : null}
              {link ? (
                <div className="home-sync-address">
                  <p className="home-sync-setting">Public link</p>
                  {link.ok ? (
                    <div className="home-sync-address-row">
                      <span className="home-sync-address-url" title={link.url}>
                        {link.url}
                      </span>
                      <button type="button" className="home-sync-copy" onClick={() => void copyLink()}>
                        Copy
                      </button>
                    </div>
                  ) : (
                    <p className="home-sync-address-gap">{linkGap(link.reason)}</p>
                  )}
                  {link?.ok && copiedUrl === link.url ? (
                    <p className="home-sync-address-gap" role="status">
                      Copied.
                    </p>
                  ) : linkNote ? (
                    <p className="home-sync-address-gap" role="status">
                      {linkNote}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <div
                className="home-sync-slug"
                onBlur={(event) => {
                  const next = event.relatedTarget;
                  if (next instanceof Node && event.currentTarget.contains(next)) return;
                  void commitSlug();
                }}
              >
                <div className="home-sync-slug-row">
                  <div className="home-sync-slug-field">
                  <TextInput
                    label="Page address"
                    size="sm"
                    width="100%"
                    value={slugDraft}
                    isDisabled={!settingsReady || visibilityBusy}
                    onChange={(value) => {
                      slugDraftRef.current = value;
                      setSlugDraft(value);
                    }}
                    onEnter={() => {
                      void commitSlug();
                    }}
                  />
                  </div>
                  {relayState === "current" || relayState === "changed" ? (
                    // Sharing sits with the page's address; it needs a published page.
                    <button
                      type="button"
                      className="home-sync-share"
                      onClick={() => {
                        setMenu(null);
                        openAccess(undefined, true);
                      }}
                    >
                      <Share2 size={13} aria-hidden="true" />
                      Share
                    </button>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                className="home-sync-visibility"
                aria-expanded={visibilityOpen}
                aria-controls={visibilityId}
                disabled={!settingsReady}
                onClick={() => setVisibilityOpen((open) => !open)}
              >
                <span>Visibility</span>
                <span className="home-sync-visibility-value">{visibilityLabel}</span>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <path
                    d="M3 4.5 L6 7.5 L9 4.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              {visibilityOpen ? (
                <div
                  role="radiogroup"
                  aria-label="Visibility"
                  id={visibilityId}
                  onKeyDown={(event) => {
                    if (!settingsReady || visibilityBusy) return;
                    if (
                      event.key !== "ArrowDown" &&
                      event.key !== "ArrowUp" &&
                      event.key !== "ArrowLeft" &&
                      event.key !== "ArrowRight"
                    ) {
                      return;
                    }
                    event.preventDefault();
                    const index = VISIBILITY_OPTIONS.findIndex(
                      (option) => option.value === publicationRef.current?.settings.visibility,
                    );
                    const delta = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
                    const next =
                      VISIBILITY_OPTIONS[
                        (Math.max(0, index) + delta + VISIBILITY_OPTIONS.length) % VISIBILITY_OPTIONS.length
                      ];
                    if (!next) return;
                    void chooseVisibility(next.value);
                    const group = event.currentTarget;
                    queueMicrotask(() => {
                      group.querySelector<HTMLButtonElement>(`[data-visibility="${next.value}"]`)?.focus();
                    });
                  }}
                >
                  {VISIBILITY_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      data-visibility={option.value}
                      aria-checked={publication?.settings.visibility === option.value}
                      disabled={!settingsReady || visibilityBusy}
                      onClick={() => void chooseVisibility(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : null}
              {settingsFailed ? (
                <button type="button" onClick={() => setSettingsLoad((load) => load + 1)}>
                  Try again
                </button>
              ) : null}
              {visibilityNote ? <p className="home-sync-setting-note">{visibilityNote}</p> : null}
              <AccessMenuSection
                onManage={(personId) => {
                  setMenu(null);
                  openAccess(personId);
                }}
              />
            </div>
          ) : null}
          {menu === "preview" && bioMode !== "preview" ? (
            <div className="home-pub-menu home-sync-menu" role="menu" aria-label="Preview">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onPreview("here");
                  setMenu(null);
                }}
              >
                This window
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onPreview("window");
                  setMenu(null);
                }}
              >
                New window
              </button>
            </div>
          ) : null}
          {menu === "publish" && showPublish ? publishMenu() : null}
        </div>
      </div>
      <div className="home-bar-end" ref={root}>
        {publishNote || notice ? (
          <p className="home-pub-status" role="status">
            {publishNote || notice}
          </p>
        ) : null}
        {/* Home's layout controls sit beside the right panel's button, as a row of layout buttons. */}
        {layoutControls && panelsShown ? <HomeLayoutMenu /> : null}
        {onAssist && assistant ? (
          <AssistantToggle open={assistant.open} onAssist={onAssist} />
        ) : null}
      </div>
      <WindowControls />
    </header>
  );
}

const VISIBILITY_OPTIONS: Array<{
  value: WorkMapPublicationSettings["visibility"];
  label: string;
  short: string;
}> = [
  { value: "public", label: "Public", short: "Public" },
  { value: "unlisted", label: "Unlisted", short: "Unlisted" },
  { value: "access-controlled", label: "Access controlled", short: "Access controlled" },
  { value: "stealth", label: "Stealth — hide identity", short: "Stealth" },
  { value: "anonymous", label: "Anonymous — redact career detail", short: "Anonymous" },
  { value: "private", label: "Private — keep off the relay", short: "Private" },
];

function linkGap(reason: "private" | "access-controlled" | "slug" | "origin"): string {
  if (reason === "private") return "A private career has no public link.";
  if (reason === "access-controlled") return "An access-controlled career uses its own link.";
  if (reason === "slug") return "Save a page address to get a link.";
  return "The link appears once the Relay is connected.";
}

type PublicationDraft = {
  settings: WorkMapPublicationSettings;
  updatedAt: string | null;
};

function relayName(relay: RelayStatus | null): string {
  if (!relay) return "Relay, status unknown";
  if (relay.state === "private") {
    return relay.publishedAt ? "Relay, private, snapshot still published" : "Relay, private";
  }
  if (relay.state === "unpublished") return "Relay, not published";
  if (relay.state === "current") return "Relay, up to date";
  const count = relay.changes.length;
  return count > 0 ? `Relay, ${count} ${count === 1 ? "change" : "changes"}` : "Relay, changes to publish";
}

function relayLead(
  relay: RelayStatus | null,
  plan: { lead: string; lines: string[] } | null,
): string {
  if (!relay) return "The Relay status has not come back yet.";
  if (relay.state === "private") {
    return relay.publishedAt
      ? "A published snapshot is still on the Relay."
      : "A private career stays off the Relay.";
  }
  return plan?.lead ?? "The Relay status has not come back yet.";
}

function describePublish(relay: RelayStatus | null): { lead: string; lines: string[] } | null {
  if (!relay || relay.state === "private") return null;
  if (relay.state === "unpublished") {
    return { lead: "This puts your career on the Relay for the first time.", lines: [] };
  }
  if (relay.state === "current") {
    return { lead: "The Relay already matches your career.", lines: [] };
  }
  const since = new Date(relay.publishedAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  return relay.changes.length > 0
    ? { lead: `Since ${since}:`, lines: relay.changes }
    : { lead: "Only private details changed. The Relay looks the same.", lines: [] };
}

function shortcutLabel(): string {
  if (typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform)) {
    return "⌘K";
  }
  return "Ctrl K";
}


type BarMenu = "user" | "notices" | "publish" | "preview" | "relay" | "requests" | "chat" | AppMenu["id"] | "app:all";
type AppMenuItem = { label: string; keys?: string; run?: () => void; href?: string; download?: string } | "separator";
type AppMenu = { id: "app:career" | "app:view" | "app:publish" | "app:help"; label: string; items: AppMenuItem[] };

/**
 * Career, View, Publish and Help across the start of the bar. With one open,
 * pointing at another opens that one instead. A narrow window folds them into
 * one button.
 */
function AppMenus({
  open,
  onOpen,
  items,
}: {
  open: BarMenu | null;
  onOpen: (menu: BarMenu | null) => void;
  items: AppMenu[];
}) {
  const anyOpen = typeof open === "string" && open.startsWith("app:");
  const list = (entries: AppMenuItem[], key: string) =>
    entries.map((item, index) =>
      item === "separator" ? (
        <div key={`${key}-sep-${index}`} className="home-appmenu-separator" role="separator" />
      ) : item.href ? (
        <a
          key={item.label}
          className="home-appmenu-item"
          role="menuitem"
          href={item.href}
          download={item.download}
          onClick={() => {
            onOpen(null);
            item.run?.();
          }}
        >
          <span>{item.label}</span>
        </a>
      ) : (
        <button
          key={item.label}
          type="button"
          className="home-appmenu-item"
          role="menuitem"
          onClick={() => {
            onOpen(null);
            item.run?.();
          }}
        >
          <span>{item.label}</span>
          {item.keys ? <kbd>{item.keys}</kbd> : null}
        </button>
      ),
    );
  return (
    <nav className="home-appmenu" aria-label="Application menu">
      <div className="home-appmenu-all">
        <button
          type="button"
          className="home-appmenu-top"
          aria-label="Application menu"
          title="Application menu"
          aria-haspopup="menu"
          aria-expanded={open === "app:all"}
          onClick={() => onOpen(open === "app:all" ? null : "app:all")}
        >
          <MenuIcon size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        {open === "app:all" ? (
          <div className="home-appmenu-list" role="menu" aria-label="Application menu">
            {items.map((menu, index) => (
              <div key={menu.id} role="group" aria-label={menu.label}>
                {index ? <div className="home-appmenu-separator" role="separator" /> : null}
                <p className="home-appmenu-heading">{menu.label}</p>
                {list(menu.items, menu.id)}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {items.map((menu) => (
        <div key={menu.id} className="home-appmenu-one">
          <button
            type="button"
            className="home-appmenu-top"
            aria-label={`${menu.label} menu`}
            aria-haspopup="menu"
            aria-expanded={open === menu.id}
            onClick={() => onOpen(open === menu.id ? null : menu.id)}
            onMouseEnter={() => {
              if (anyOpen && open !== menu.id) onOpen(menu.id);
            }}
          >
            {menu.label}
          </button>
          {open === menu.id ? (
            <div className="home-appmenu-list" role="menu" aria-label={menu.label}>
              {list(menu.items, menu.id)}
            </div>
          ) : null}
        </div>
      ))}
    </nav>
  );
}

const ADD_KINDS: Array<{ kind: CareerHistorySectionKey; label: string }> = [
  { kind: "job", label: "Job" },
  { kind: "internship", label: "Internship" },
  { kind: "school", label: "School" },
];

/** "+" in the bar; opens into "+ Add ▾" with the kinds of role. */
function AddMenu({ onAdd, openRequest }: { onAdd: (kind: CareerHistorySectionKey) => void; openRequest: number }) {
  return (
    <BarPillMenu
      name="Add"
      mark={<Plus size={14} strokeWidth={2.2} aria-hidden="true" />}
      label="Add"
      tone="plain"
      openRequest={openRequest}
      items={ADD_KINDS.map((item) => ({ label: item.label, run: () => onAdd(item.kind) }))}
    />
  );
}

const REQUEST_TABS: Array<{ tab: RequestsTab; label: string }> = [
  { tab: "new", label: "New request" },
  { tab: "sent", label: "Sent" },
  { tab: "received", label: "Received" },
  { tab: "history", label: "History" },
];

/** "Rq" in the bar, with how many wait on you; opens into "Rq Requests ▾" with the window's tabs. */
function RequestsMenu({ onRequests }: { onRequests: (tab: RequestsTab) => void }) {
  const waiting = useRequestsWaiting();
  return (
    <BarPillMenu
      name={waiting ? `Requests, ${waiting} waiting on you` : "Requests"}
      mark="Rq"
      label="Requests"
      tone="navy"
      badge={waiting}
      items={REQUEST_TABS.map((item) => ({ label: item.label, run: () => onRequests(item.tab) }))}
    />
  );
}
