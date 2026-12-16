import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { formatHistoryPeriod, type CareerHistorySectionKey } from "@core/career-history";
import { careerMonth } from "@core/career-timeline";
import type { MapSettings } from "@core/map-settings";
import { roleHasMapPlace } from "@core/home-workspace";
import type { HomeStepSetAside } from "@core/home-next-steps";
import type { WorkMapRole } from "@core/work-map";
import { ArrowLeft, BriefcaseBusiness, FileText, GraduationCap, type LucideIcon } from "lucide-react";
import { CareerMap } from "./CareerMap";
import { CareerHistoryWorkspace } from "./CareerHistoryWorkspace";
import { HomeWorkspace } from "./HomeWorkspace";
import type { MapFitMode } from "./map-camera";
import { AchievementPopout } from "./AchievementPopout";
import { RoleHistoryPanel } from "./RoleHistoryPanel";
import { RoleView, type RoleFocusRequest } from "./RoleView";
import { RoleScrollbar } from "./RoleScrollbar";
import type { RoleSearchTarget } from "@core/role-search";
import { AssistantPanelHead } from "./AssistantPanel";
import type { AssistantAction } from "@core/assistant-panel";
import "./home-center.css";

/** The set-aside next steps, or null when they couldn't be read. */
async function fetchSetAsides(signal?: AbortSignal): Promise<HomeStepSetAside[] | null> {
  try {
    const response = await fetch("/api/home-step-set-asides", { signal });
    if (!response.ok) return null;
    return ((await response.json()) as { setAsides?: HomeStepSetAside[] }).setAsides ?? [];
  } catch {
    return null;
  }
}

export function HomeCenter({
  revision = 0,
  focusRoleId,
  onSelectRole,
  onOpenRole,
  onCloseRole,
  viewRequest = null,
  roleRequest = null,
  scheduleRevision = 0,
  pageContent = null,
  onStart,
  roleView = false,
  onRoleSaved,
  assistant,
}: {
  revision?: number;
  /** Bumps when Settings changes what the Schedule card shows. */
  scheduleRevision?: number;
  focusRoleId: string | null;
  onSelectRole: (id: string) => void;
  /** Opens a role in Career History, at a section when given one. Used by the Home workspace panel. */
  onOpenRole?: (id: string, target?: RoleSearchTarget) => void;
  /** Closes the open role, back to the Career History list. */
  onCloseRole?: () => void;
  /** A first step: add a job, internship or school, or import a resume. */
  onStart?: (action: CareerHistorySectionKey | "import") => void;
  viewRequest?: { id: number; updates: boolean; updateId: string | null } | null;
  /** Something on the focused role to show, such as a search hit. */
  roleRequest?: RoleFocusRequest | null;
  pageContent?: ReactNode;
  /** On Career History, a focused role is shown here, with its History in place of Recent. */
  roleView?: boolean;
  onRoleSaved?: () => void;
  /** The assistant panel's switch and close, at the top of History and Updates. */
  assistant?: { chatPopped: boolean; onAssist: (action: AssistantAction) => void };
}) {
  const [roles, setRoles] = useState<WorkMapRole[]>([]);
  const [settings, setSettings] = useState<MapSettings | null>(null);
  // null until the first load ends; a failed load counts as an empty list, and a failed reload keeps the last list.
  const [setAsides, setSetAsides] = useState<HomeStepSetAside[] | null>(null);
  const [view, setView] = useState<CenterView>("story");
  const [updateId, setUpdateId] = useState<string | null>(null);
  const [error, setError] = useState("");
  // The roles have loaded once, so an empty story is really empty.
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => new Date());
  // Bumps when Home comes back into view, so what changed elsewhere shows up.
  const [fresh, setFresh] = useState(0);
  const [recentLens, setRecentLens] = useState<RecentLens>("recent");
  const [recentQuery, setRecentQuery] = useState("");
  const [recentFilter, setRecentFilter] = useState<RecentFilter>("all");
  const [recentSort, setRecentSort] = useState<RecentSort>("date");
  // An entry picked in a role's History, shown in the role beside it.
  const [roleFocus, setRoleFocus] = useState<RoleFocusRequest | null>(null);
  const [popoutAchievement, setPopoutAchievement] = useState<string | null>(null);
  // A request is for the role it came with: another role starts fresh.
  useEffect(() => setRoleFocus(null), [focusRoleId]);
  // Leaving the role drops its request too, so opening the role again doesn't replay it.
  useEffect(() => {
    if (!roleView) setRoleFocus(null);
  }, [roleView]);
  useEffect(() => {
    if (roleRequest) setRoleFocus(roleRequest);
  }, [roleRequest]);
  // A different role closes an achievement left open.
  useEffect(() => setPopoutAchievement(null), [focusRoleId]);

  useEffect(() => {
    if (!viewRequest) return;
    setView(viewRequest.updates ? "story" : "map");
    setUpdateId(viewRequest.updateId);
  }, [viewRequest]);

  // Both loaders below take a number from here, and only the latest one may change the roles:
  // a focus refresh that started before a save's reload must not land after it.
  const rolesRequest = useRef(0);
  // One count for every set-aside read, so an older read that lands late can't undo a newer one.
  const setAsideRequest = useRef(0);
  // The newest read that came back, so a failed older one can't replay its change over it.
  const setAsideRead = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const mine = ++rolesRequest.current;
    void fetch("/api/work-map", { signal: controller.signal })
      .then(async (response) => {
        if (cancelled || mine !== rolesRequest.current) return;
        if (!response.ok) {
          setError("The map could not be loaded.");
          return;
        }
        const body = (await response.json()) as { roles?: WorkMapRole[] };
        if (cancelled || mine !== rolesRequest.current) return;
        setRoles(body.roles ?? []);
        setLoaded(true);
        setError("");
      })
      .catch((error: unknown) => {
        if (cancelled || mine !== rolesRequest.current || (error instanceof DOMException && error.name === "AbortError")) return;
        setError("The map could not be loaded.");
      });
    const asideRead = ++setAsideRequest.current;
    void fetchSetAsides(controller.signal).then((list) => {
      if (cancelled) return;
      if (list) setAsideRead.current = Math.max(setAsideRead.current, asideRead);
      if (asideRead === setAsideRequest.current) setSetAsides((current) => list ?? current ?? []);
      else if (!list) setSetAsides((current) => current ?? []);
    });
    void fetch("/api/maps", { signal: controller.signal })
      .then(async (response) => {
        if (cancelled || !response.ok) return;
        const body = (await response.json()) as { settings?: MapSettings };
        if (cancelled || !body.settings) return;
        setSettings(body.settings);
      })
      .catch((error: unknown) => {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return;
        setSettings(null);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [revision]);

  useEffect(() => {
    // Until the first load lands, that load is the fresh one, and an older response must not overwrite a newer.
    if (fresh === 0 || !loaded) return;
    const controller = new AbortController();
    let cancelled = false;
    setNow(new Date());
    const asideRead = ++setAsideRequest.current;
    void fetchSetAsides(controller.signal).then((list) => {
      if (cancelled) return;
      if (list) setAsideRead.current = Math.max(setAsideRead.current, asideRead);
      if (list && asideRead === setAsideRequest.current) setSetAsides(list);
      // A failed read never leaves the card waiting: with nothing read yet, there is nothing set aside.
      else if (!list) setSetAsides((current) => current ?? []);
    });
    const mine = ++rolesRequest.current;
    void fetch("/api/work-map", { signal: controller.signal })
      .then(async (response) => {
        if (cancelled || mine !== rolesRequest.current || !response.ok) return;
        const body = (await response.json()) as { roles?: WorkMapRole[] };
        if (cancelled || mine !== rolesRequest.current) return;
        setRoles(body.roles ?? []);
        // The roles are here now, so an earlier reload's failure no longer stands.
        setError("");
      })
      .catch(() => {
        // A failed refresh keeps what Home already shows.
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [fresh, loaded]);

  useEffect(() => {
    const bump = () => setFresh((count) => count + 1);
    const onVisible = () => {
      if (document.visibilityState === "visible") bump();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", bump);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", bump);
    };
  }, []);

  // Home's workspace comes back into view: a tool page closes, or a role closes.
  const wasAway = useRef(false);
  useEffect(() => {
    const away = Boolean(pageContent) || roleView;
    if (wasAway.current && !away) setFresh((count) => count + 1);
    wasAway.current = away;
  }, [pageContent, roleView]);

  const focus = roles.find((role) => role.id === focusRoleId) ?? null;
  const showRole = roleView && Boolean(focus) && !pageContent;
  const updates = useMemo(
    () => liveUpdates(focus ? [focus] : roles.filter((role) => role.isCurrent), now),
    [focus, roles, now],
  );
  const openUpdate = updates.find((item) => item.id === updateId) ?? null;
  const recentItems = updates.filter((item) =>
    recentLens === "notes" ? item.kind === "Note" : recentLens === "milestones" ? item.kind === "Milestone" : true,
  );
  const recentFiltered = recentItems.filter((item) => matchesRecentFilter(item, recentFilter));
  const recentNeedle = recentQuery.trim().toLowerCase();
  const recentShown = (recentNeedle
    ? recentFiltered.filter((item) =>
        [item.kind, item.organization, item.text, item.stamp].join(" ").toLowerCase().includes(recentNeedle),
      )
    : recentFiltered
  )
    .slice()
    .sort((left, right) => compareRecent(left, right, recentSort));
  const placed = roles.filter(roleHasMapPlace);
  const mapFit: MapFitMode = focus && roleHasMapPlace(focus) ? "pin" : focus ? "hold" : "visible";

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Home's own pick of a role, and the places a lookup didn't find. They live here, not in the
  // workspace, because the map and a role page replace the workspace and would start them over.
  // Both start over on reload; the pick never moves Career History's focus.
  const [homePick, setHomePick] = useState<string | null>(null);
  const [unknownPlaces, setUnknownPlaces] = useState<string[]>([]);

  function chooseStage(next: CenterView) {
    setView(next);
    setUpdateId(null);
  }

  function openRecent(id: string) {
    setUpdateId(id);
  }

  // The story and a role keep a column at the right (Recent, or the role's History);
  // it stands as its own card beside the main one.
  const roleScrollRef = useRef<HTMLDivElement>(null);
  const split = !pageContent && (view !== "map" || Boolean(showRole && focus));

  return (
    <div className={split ? "home-center is-split" : "home-center"}>
      <main
        className="home-stage home-center-live"
        aria-label={pageContent ? "Page" : view === "map" ? "Map" : "Career story"}
      >
        {pageContent || view !== "map" ? null : (
          <div className="home-center-bar">
            <div className="home-center-tabs">
              <button type="button" className="home-center-back" onClick={() => chooseStage("story")}>
                <Icon icon={ArrowLeft} size="sm" />
                Story
              </button>
              <h1 className="home-center-title">Map</h1>
            </div>
          </div>
        )}
        <div className="home-center-stage" id="home-center-panel">
          <div className="home-story-layout">
            {pageContent ? (
              <div className="home-story-page">{pageContent}</div>
            ) : showRole && focus ? (
              <div className="home-role" ref={roleScrollRef}>
                <RoleView role={focus} roles={roles} onSaved={() => onRoleSaved?.()} focusRequest={roleFocus} onClose={onCloseRole} mapSettings={settings} />
                <RoleScrollbar scroller={roleScrollRef} />
              </div>
            ) : view === "map" ? (
              <div className="home-center-map">
                {error ? <p className="home-center-empty">{error}</p> : null}
                <CareerMap
                  emptyNote={
                    placed.length === 0
                      ? { title: "No places yet.", detail: "Roles with a workplace show up here." }
                      : null
                  }
                  fitKey={`${focusRoleId ?? "all"}:${mapFit}:${placed.map((role) => role.id).join(",")}`}
                  fitMode={mapFit}
                  onSelect={onSelectRole}
                  roles={roles}
                  selectedId={focusRoleId}
                  settings={settings}
                  viewKey="home-center"
                />
              </div>
            ) : roleView && roles.length > 0 ? (
              <CareerHistoryWorkspace
                roles={roles}
                now={now}
                settings={settings}
                setAsides={setAsides}
                unknownPlaces={unknownPlaces}
                onOpenRole={onSelectRole}
                onOpenEntry={(id, entry) => onOpenRole?.(id, { history: entry })}
                onOpenMap={() => chooseStage("map")}
                onRolesChanged={() => onRoleSaved?.()}
              />
            ) : roles.length > 0 ? (
              <HomeWorkspace
                roles={roles}
                now={now}
                refreshKey={fresh + scheduleRevision}
                settings={settings}
                setAsides={setAsides}
                onReloadSetAsides={async (change) => {
                  const asideRead = ++setAsideRequest.current;
                  const list = await fetchSetAsides();
                  if (list) setAsideRead.current = Math.max(setAsideRead.current, asideRead);
                  if (list && asideRead === setAsideRequest.current) setSetAsides(list);
                  // A failed read keeps the list on screen, with the change just saved applied to it,
                  // unless a newer read has already come back with the truth.
                  else if (!list && asideRead > setAsideRead.current) setSetAsides((current) => change(current ?? []));
                }}
                onSelectRole={onSelectRole}
                onOpenRole={(id, target) => onOpenRole?.(id, target)}
                onOpenMap={() => chooseStage("map")}
                onPlaced={() => onRoleSaved?.()}
                onRolesChanged={() => onRoleSaved?.()}
                picked={homePick}
                onPick={setHomePick}
                unknownPlaces={unknownPlaces}
                onUnknownPlaces={setUnknownPlaces}
              />
              ) : (
                error || !loaded || !onStart ? (
                  <p className="home-center-empty">{error || (loaded ? "Nothing in the story yet." : "")}</p>
                ) : (
                  <section className="home-center-start" aria-labelledby="home-center-start-title">
                    {/* The tour points at the words and buttons, so its card can sit just below them. */}
                    <div className="home-center-start-lead" data-tour="start">
                    <h2 id="home-center-start-title">Start your story</h2>
                    <p>
                      Add the jobs and schools you&apos;ve had. Each one becomes part of your story, your map and, for
                      the job you&apos;re in now, your schedule.
                    </p>
                    <div className="home-center-start-actions">
                      {/* On Career History the empty list holds these, so they show once. */}
                      {roleView ? null : (
                        <StartChoice lead icon={BriefcaseBusiness} label="Add your first job" hint="A title or an organization is enough to start." onClick={() => onStart("job")} />
                      )}
                      <StartChoice icon={FileText} label="Read a resume" hint="Fills in several jobs at once. Needs an AI model." onClick={() => onStart("import")} />
                      {roleView ? null : (
                        <StartChoice icon={GraduationCap} label="Add a school" hint="A program or a school is enough to start." onClick={() => onStart("school")} />
                      )}
                    </div>
                    </div>
                    <StartPreview />
                  </section>
                )
              )}
                {showRole && focus ? (
                  <section className="home-story-recent home-role-history">
                    {assistant ? (
                      <AssistantPanelHead tab="history" historyLabel="History" chatPopped={assistant.chatPopped} onAssist={assistant.onAssist} />
                    ) : null}
                    <RoleHistoryPanel
                      role={focus}
                      onSaved={() => onRoleSaved?.()}
                      onSelect={(target) =>
                        // For now an achievement opens in a popout; people and the start show in the role.
                        target.kind === "achievement" ? setPopoutAchievement(target.id) : setRoleFocus({ ...target, nonce: Date.now() })
                      }
                    />
                    {popoutAchievement && focus ? (
                      <AchievementPopout
                        role={focus}
                        achievementId={popoutAchievement}
                        onClose={() => setPopoutAchievement(null)}
                        onSaved={() => onRoleSaved?.()}
                      />
                    ) : null}
                  </section>
                ) : (
                <section className="home-story-recent" aria-label="Recent events">
                  {assistant ? (
                    <AssistantPanelHead tab="history" historyLabel="Updates" chatPopped={assistant.chatPopped} onAssist={assistant.onAssist} />
                  ) : null}
                  <div className="home-story-recent-switch">
                    <SegmentedControl
                      label="Recent views"
                      size="sm"
                      layout="fill"
                      value={recentLens}
                      onChange={(value) => {
                        setRecentLens(value === "notes" || value === "milestones" ? value : "recent");
                        setUpdateId(null);
                      }}
                    >
                      <SegmentedControlItem value="recent" label="Recent" />
                      <SegmentedControlItem value="notes" label="Notes" />
                      <SegmentedControlItem value="milestones" label="Milestones" />
                    </SegmentedControl>
                  </div>
                  <div className="home-story-recent-find">
                    <TextInput
                      label={`Search ${recentLensLabel(recentLens).toLowerCase()}`}
                      isLabelHidden
                      placeholder="Search..."
                      size="sm"
                      hasClear
                      startIcon={MagnifyingGlassIcon}
                      value={recentQuery}
                      onChange={(value) => {
                        setRecentQuery(value);
                        setUpdateId(null);
                      }}
                    />
                    <Selector
                      label="Filter recent"
                      isLabelHidden
                      size="sm"
                      variant="ghost"
                      value={recentFilter}
                      onChange={(value) => {
                        setRecentFilter(
                          value === "notes" || value === "milestones" || value === "updates" ? value : "all",
                        );
                        setUpdateId(null);
                      }}
                      options={[
                        { value: "all", label: "All" },
                        { value: "notes", label: "Notes" },
                        { value: "milestones", label: "Milestones" },
                        { value: "updates", label: "Updates" },
                      ]}
                    />
                    <Selector
                      label="Sort recent"
                      isLabelHidden
                      size="sm"
                      variant="ghost"
                      value={recentSort}
                      onChange={(value) => {
                        setRecentSort(
                          value === "type" || value === "company" || value === "achievement" ? value : "date",
                        );
                      }}
                      options={[
                        { value: "date", label: "Date" },
                        { value: "type", label: "Type" },
                        { value: "company", label: "Company" },
                        { value: "achievement", label: "Achievement" },
                      ]}
                    />
                  </div>
                  <ScrollableArea className="home-story-recent-scroll" label={recentLensLabel(recentLens)}>
                    <div className="home-story-panel home-story-recent-card">
                      {recentShown.length > 0 ? (
                        <ul>
                          {recentShown.map((item) => (
                            <li key={item.id}>
                              <button type="button" onClick={() => openRecent(item.id)}>
                                <strong>{`${item.kind || "Update"} · ${item.organization}`}</strong>
                                <span>{item.text}</span>
                                {item.stamp ? <time dateTime={item.when}>{item.stamp}</time> : null}
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p>
                          {recentNeedle || recentFilter !== "all"
                            ? "No matches."
                            : recentEmpty(recentLens, focus)}
                        </p>
                      )}
                    </div>
                  </ScrollableArea>
                </section>
                )}
          </div>
        </div>
      </main>
      <Dialog
        isOpen={openUpdate != null}
        onOpenChange={(open) => {
          if (!open) setUpdateId(null);
        }}
        purpose="info"
        width={560}
      >
        {openUpdate ? (
          <Layout
            padding={4}
            header={
              <DialogHeader
                title={openUpdate.organization || "Update"}
                subtitle={[openUpdate.kind, openUpdate.frame].filter(Boolean).join(" · ") || undefined}
                hasDivider={false}
                startContent={
                  <Button
                    label="Back"
                    variant="ghost"
                    isIconOnly
                    icon={<Icon icon={ArrowLeft} />}
                    onClick={() => setUpdateId(null)}
                  />
                }
                onOpenChange={() => setUpdateId(null)}
              />
            }
            content={
              <LayoutContent label="Recent detail">
                <p className="home-recent-detail">{openUpdate.text}</p>
              </LayoutContent>
            }
          />
        ) : null}
      </Dialog>
    </div>
  );
}

type CenterView = "story" | "map";
type RecentLens = "recent" | "notes" | "milestones";
type RecentFilter = "all" | "notes" | "milestones" | "updates";
type RecentSort = "date" | "type" | "company" | "achievement";

function matchesRecentFilter(item: LiveUpdate, filter: RecentFilter) {
  if (filter === "notes") return item.kind === "Note";
  if (filter === "milestones") return item.kind === "Milestone";
  if (filter === "updates") return item.kind !== "Note" && item.kind !== "Milestone";
  return true;
}

function compareRecent(left: LiveUpdate, right: LiveUpdate, sort: RecentSort) {
  if (sort === "date") {
    const ranked = (right.when || "").localeCompare(left.when || "");
    if (ranked !== 0) return ranked;
  } else {
    const value =
      sort === "type"
        ? [left.kind, right.kind]
        : sort === "company"
          ? [left.organization, right.organization]
          : [left.text, right.text];
    const ranked = value[0].localeCompare(value[1], undefined, { sensitivity: "base" });
    if (ranked !== 0) return ranked;
  }
  return left.id.localeCompare(right.id);
}

function recentLensLabel(lens: RecentLens) {
  if (lens === "notes") return "Notes";
  if (lens === "milestones") return "Milestones";
  return "Recent";
}

function recentEmpty(lens: RecentLens, focus: WorkMapRole | null) {
  if (lens === "notes") return "No notes yet.";
  if (lens === "milestones") return "No milestones yet.";
  return focus ? "Nothing recorded for this role yet." : "Nothing new from the jobs you're in.";
}

export function StoryTimeline({
  roles,
  now,
  onSelect,
}: {
  roles: WorkMapRole[];
  now: Date;
  onSelect: (id: string) => void;
}) {
  const nowIndex = now.getFullYear() * 12 + now.getMonth();
  const spans = roles
    .map((role) => {
      const start = monthIndex(role.startDate);
      if (start == null) return null;
      const end = role.isCurrent ? nowIndex : (monthIndex(role.endDate) ?? start);
      return { role, start, end: Math.max(start, end) };
    })
    .filter((span): span is { role: WorkMapRole; start: number; end: number } => span != null)
    .sort((left, right) => left.start - right.start);
  if (spans.length === 0) return <p>Add start dates to see the timeline.</p>;
  const first = Math.floor(spans[0].start / 12) * 12;
  const last = Math.max(nowIndex, ...spans.map((span) => span.end)) + 1;
  const width = Math.max(1, last - first);
  const lanes: number[] = [];
  const placed = spans.map((span) => {
    let lane = lanes.findIndex((end) => end < span.start);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = span.end;
    return { ...span, lane };
  });
  const firstYear = first / 12;
  const lastYear = Math.floor((last - 1) / 12);
  const step = Math.max(1, Math.ceil((lastYear - firstYear) / 6));
  const years: number[] = [];
  for (let year = firstYear; year <= lastYear; year += step) years.push(year);
  return (
    <div className="home-story-timeline-track" style={{ height: `${lanes.length * 22 + 22}px` }}>
      {placed.map(({ role, start, end, lane }) => {
        const about = [role.organization, role.title, formatHistoryPeriod(role.startDate, role.endDate, role.isCurrent)]
          .filter(Boolean)
          .join(" · ");
        return (
          <button
            key={role.id}
            type="button"
            className={role.isCurrent ? "home-story-timeline-bar is-current" : "home-story-timeline-bar"}
            style={{
              left: `${((start - first) / width) * 100}%`,
              width: `max(0.5rem, ${((end - start + 1) / width) * 100}%)`,
              top: `${lane * 22}px`,
            }}
            title={about}
            aria-label={about}
            onClick={() => onSelect(role.id)}
          >
            <span className="home-story-timeline-label" aria-hidden="true">
              {role.organization || role.title || "Role"}
            </span>
          </button>
        );
      })}
      <div className="home-story-timeline-axis" aria-hidden="true">
        {years.map((year) => (
          <span key={year} style={{ left: `${((year * 12 - first) / width) * 100}%` }}>
            {year}
          </span>
        ))}
      </div>
    </div>
  );
}

function monthIndex(value: string): number | null {
  const month = careerMonth(value);
  if (!month) return null;
  const [year, part] = month.split("-").map(Number);
  return year * 12 + (part - 1);
}

type StoryFeed = {
  jobs: number;
  highlights: StoryHighlight[];
};

type StoryHighlight = {
  id: string;
  title: string;
  line: string;
  text: string;
};

/** The career page preview's job count and highlights. */
export function storyFeed(roles: WorkMapRole[]): StoryFeed {
  return {
    jobs: roles.filter((role) => role.kind === "job").length,
    highlights: storyHighlights(roles),
  };
}

function storyHighlights(roles: WorkMapRole[]): StoryHighlight[] {
  const current = roles.filter((role) => role.isCurrent);
  const pool = (current.length > 0 ? current : roles)
    .slice()
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  return pool.slice(0, 2).map((role) => {
    const told =
      role.details.summary.trim() ||
      role.achievements.find((line) => line.trim())?.trim() ||
      role.description.trim();
    return {
      id: role.id,
      title: role.organization || role.title || "Role",
      line: [role.title, formatHistoryPeriod(role.startDate, role.endDate, role.isCurrent)].filter(Boolean).join(" · "),
      // Empty when nothing is written: Home says so to the owner; the preview, built for visitors, shows nothing.
      text: told,
    };
  });
}


type LiveUpdate = {
  id: string;
  organization: string;
  kind: string;
  text: string;
  stamp: string;
  frame: string;
  when: string;
  ownDate: boolean;
};

export function liveUpdates(roles: WorkMapRole[], now = new Date()): LiveUpdate[] {
  return roles.flatMap((role) => {
    const organization = role.organization || role.title || "Role";
    const frame = formatHistoryPeriod(role.startDate, role.endDate, role.isCurrent);
    const stamp = inboxStamp(role.startDate, now);
    const items: LiveUpdate[] = [];
    const summary = role.details.summary.trim();
    if (summary) {
      items.push({
        id: `${role.id}-now`,
        organization,
        kind: "Now",
        text: summary,
        stamp,
        frame,
        when: role.startDate,
        ownDate: false,
      });
    }
    const moments = [
      ...role.details.events.map((item) => ({ ...item, kind: "Event" })),
      ...role.details.milestones.map((item) => ({ ...item, kind: "Milestone" })),
      ...role.details.notes.map((item) => ({ ...item, kind: "Note" })),
    ].sort((a, b) => b.date.localeCompare(a.date));
    for (const moment of moments) {
      const text = [moment.title, moment.detail].filter(Boolean).join(" — ");
      if (!text) continue;
      const when = inboxStamp(moment.date, now);
      items.push({
        id: moment.id,
        organization,
        kind: moment.kind,
        text,
        stamp: when || stamp,
        frame: when || frame,
        when: moment.date,
        ownDate: Boolean(when),
      });
    }
    role.achievements.forEach((text, index) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      // Only an achievement's own month is shown; without one it has no date, as on the role.
      const date = role.achievementDates?.[index] ?? "";
      const when = inboxStamp(date, now);
      items.push({
        id: `${role.id}-done-${index}`,
        organization,
        kind: "Achievement",
        text: trimmed,
        stamp: when,
        frame: when || frame,
        when: when ? date : role.startDate,
        ownDate: Boolean(when),
      });
    });
    return items;
  });
}

function inboxStamp(value: string, now = new Date()): string {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(value.trim());
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = match[3] ? Number(match[3]) : null;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const label = months[month];
  if (!label) return "";
  if (year === now.getFullYear()) return day && day !== 1 ? `${label} ${day}` : label;
  return day && day !== 1 ? `${label} ${day}, ${year}` : `${label} ${year}`;
}

/** One way to begin, as a card: what it does and what it takes. */
function StartChoice({
  icon: Mark,
  label,
  hint,
  lead = false,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
  lead?: boolean;
  onClick: () => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      className={lead ? "home-center-choice is-lead" : "home-center-choice"}
      aria-labelledby={`${id}-label`}
      aria-describedby={`${id}-hint`}
      onClick={onClick}
    >
      <Mark size={22} strokeWidth={1.6} aria-hidden="true" />
      <strong id={`${id}-label`}>{label}</strong>
      <span id={`${id}-hint`}>{hint}</span>
    </button>
  );
}

/** A faint outline of the timeline and map an empty career will grow into. */
function StartPreview() {
  return (
    <figure className="home-center-ghost">
      <div className="home-center-ghost-art" aria-hidden="true">
        <div className="home-center-ghost-timeline">
          <span />
          <span />
          <span />
        </div>
        <div className="home-center-ghost-map">
          <i />
          <i />
        </div>
        <div className="home-center-ghost-schedule">
          <span />
          <span />
        </div>
      </div>
      <figcaption>Your timeline, map and schedule fill in here as you add jobs.</figcaption>
    </figure>
  );
}
