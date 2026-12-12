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
import { formatHistoryPeriod, presentCareerHistoryStats } from "@core/career-history";
import { careerMonth, rolesToConfirmCurrent } from "@core/career-timeline";
import type { MapSettings } from "@core/map-settings";
import { rolesToPlace } from "@core/role-places";
import { roleCoverPhoto, type WorkMapRole } from "@core/work-map";
import { ArrowLeft, BriefcaseBusiness, FileText, GraduationCap, MapPin, type LucideIcon } from "lucide-react";
import { CareerMap } from "./CareerMap";
import type { MapFitMode } from "./map-camera";
import { AchievementPopout } from "./AchievementPopout";
import { RoleHistoryPanel } from "./RoleHistoryPanel";
import { RoleView, type RoleFocusRequest } from "./RoleView";
import { RoleScrollbar } from "./RoleScrollbar";
import { AssistantPanelHead } from "./AssistantPanel";
import type { AssistantAction } from "@core/assistant-panel";
import "./home-center.css";

export function HomeCenter({
  revision = 0,
  focusRoleId,
  onSelectRole,
  onCloseRole,
  viewRequest = null,
  roleRequest = null,
  pageContent = null,
  onStart,
  roleView = false,
  onRoleSaved,
  assistant,
}: {
  revision?: number;
  focusRoleId: string | null;
  onSelectRole: (id: string) => void;
  /** Closes the open role, back to the Career History list. */
  onCloseRole?: () => void;
  /** A first step when the story is empty: add a job or school, or import a resume. */
  onStart?: (action: "job" | "school" | "import") => void;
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
  const [view, setView] = useState<CenterView>("story");
  const [updateId, setUpdateId] = useState<string | null>(null);
  const [error, setError] = useState("");
  // The roles have loaded once, so an empty story is really empty.
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [recentLens, setRecentLens] = useState<RecentLens>("recent");
  const [recentQuery, setRecentQuery] = useState("");
  const [recentFilter, setRecentFilter] = useState<RecentFilter>("all");
  const [recentSort, setRecentSort] = useState<RecentSort>("date");
  // An entry picked in a role's History, shown in the role beside it.
  const [roleFocus, setRoleFocus] = useState<RoleFocusRequest | null>(null);
  const [popoutAchievement, setPopoutAchievement] = useState<string | null>(null);
  // A request is for the role it came with: another role starts fresh.
  useEffect(() => setRoleFocus(null), [focusRoleId]);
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

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    void fetch("/api/work-map", { signal: controller.signal })
      .then(async (response) => {
        if (cancelled) return;
        if (!response.ok) {
          setError("The map could not be loaded.");
          return;
        }
        const body = (await response.json()) as { roles?: WorkMapRole[] };
        if (cancelled) return;
        setRoles(body.roles ?? []);
        setLoaded(true);
        setError("");
      })
      .catch((error: unknown) => {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return;
        setError("The map could not be loaded.");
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
  const placed = roles.filter(roleHasPlace);
  const mapFit: MapFitMode = focus && roleHasPlace(focus) ? "pin" : focus ? "hold" : "visible";
  // Roles whose written place the lookup doesn't know; they ask for a workplace instead.
  const [unknownPlaces, setUnknownPlaces] = useState<string[]>([]);
  const story = useMemo(() => storyFeed(roles, unknownPlaces), [roles, unknownPlaces]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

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
                <RoleView role={focus} roles={roles} onSaved={() => onRoleSaved?.()} focusRequest={roleFocus} onClose={onCloseRole} />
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
            ) : story.roles > 0 ? (
              <div className="home-story">
                  <header className="home-story-title">
                    <h1>Your career</h1>
                    <p>What you&apos;ve done so far, and what to add next.</p>
                  </header>
                  <article className="home-story-stat" data-tour="overview">
                    <span>Jobs</span>
                    <strong>{story.jobs}</strong>
                  </article>
                  <article className="home-story-stat" data-tour="overview">
                    <span>Roles</span>
                    <strong>{story.roles}</strong>
                  </article>
                  <article className="home-story-stat" data-tour="overview">
                    <span>Tenure</span>
                    <strong>{story.tenure}</strong>
                  </article>
                  <article className="home-story-stat" data-tour="overview">
                    <span>Places</span>
                    <strong>{placed.length}</strong>
                  </article>
                  <NextSteps
                    steps={story.missing}
                    onSelect={onSelectRole}
                    onPlaced={(unknown) => {
                      setUnknownPlaces(
                        roles.filter((role) => unknown.includes(role.id)).map(unknownPlaceKey),
                      );
                      onRoleSaved?.();
                    }}
                  />
                  <section className="home-story-panel home-story-timeline" aria-label="Career timeline" data-tour="overview">
                    <h2>Career timeline</h2>
                    <StoryTimeline roles={roles} now={now} onSelect={onSelectRole} />
                  </section>
                  <section className="home-story-panel home-story-highlights" aria-label="Highlights">
                    <h2>Highlights</h2>
                    <ul>
                      {story.highlights.map((item) => (
                        <li key={item.id}>
                          <button type="button" onClick={() => onSelectRole(item.id)}>
                            <strong>{item.title}</strong>
                            {item.line ? <span>{item.line}</span> : null}
                            <span>{item.text || "Nothing written for this role yet."}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                  <section className="home-story-panel home-story-mapcard" aria-label="Map" data-tour="map">
                    <h2>Map</h2>
                    <div className="home-story-map">
                      <CareerMap
                        emptyNote={
                          placed.length === 0
                            ? { title: "No places yet.", detail: "Roles with a workplace show up here." }
                            : null
                        }
                        fitKey={`card:${focusRoleId ?? "all"}:${mapFit}:${placed.map((role) => role.id).join(",")}`}
                        fitMode={mapFit}
                        onSelect={onSelectRole}
                        roles={roles}
                        selectedId={focusRoleId}
                        settings={settings}
                        viewKey="home-story-card"
                      />
                    </div>
                    <div className="home-story-mapfoot">
                      <span>{placed.length === 1 ? "1 place" : `${placed.length} places`}</span>
                      <button type="button" onClick={() => chooseStage("map")}>
                        Open map
                      </button>
                    </div>
                  </section>
                </div>
              ) : (
                error || !loaded || !onStart ? (
                  <p className="home-center-empty">{error || (loaded ? "Nothing in the story yet." : "")}</p>
                ) : (
                  <section className="home-center-start" aria-labelledby="home-center-start-title">
                    {/* The tour points at the words and buttons, so its card can sit just below them. */}
                    <div className="home-center-start-lead" data-tour="start">
                    <h2 id="home-center-start-title">Start your story</h2>
                    <p>
                      Add the jobs and schools you&apos;ve had. Each one becomes part of your story and your map, and
                      you can add detail as you go.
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
                        roles={roles}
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

type StoryGap = {
  label: string;
  roleId: string;
  /** Looks up the roles' written places instead of opening a role. */
  place?: boolean;
};

type StoryFeed = {
  jobs: number;
  roles: number;
  tenure: string;
  highlights: StoryHighlight[];
  missing: StoryGap[];
};

type StoryHighlight = {
  id: string;
  title: string;
  line: string;
  text: string;
};

/** A role and the place it was looked up under, so a corrected place is tried again. */
export function unknownPlaceKey(role: Pick<WorkMapRole, "id" | "locationLabel">): string {
  return `${role.id}\n${role.locationLabel.trim()}`;
}

export function storyFeed(roles: WorkMapRole[], unknownPlaces: string[] = []): StoryFeed {
  const stats = presentCareerHistoryStats(roles);
  return {
    jobs: roles.filter((role) => role.kind === "job").length,
    roles: roles.length,
    tenure: stats.tenure || "—",
    highlights: storyHighlights(roles),
    missing: storyMissing(roles, unknownPlaces),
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

function roleName(role: WorkMapRole): string {
  return role.organization || role.title || "this role";
}

function storyMissing(roles: WorkMapRole[], unknownPlaces: string[]): StoryGap[] {
  const unsure = rolesToConfirmCurrent(roles).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const check: StoryGap[] =
    unsure.length > 0
      ? [
          {
            label: `Check ${unsure.length === 1 ? `${roleName(unsure[0])} is` : `${unsure.length} roles are`} still current`,
            roleId: unsure[0].id,
          },
        ]
      : [];
  const newest = roles.slice().sort((a, b) => b.startDate.localeCompare(a.startDate));
  // A place stays "not found" only while it reads the same; rewriting it offers the lookup again.
  const placeable = new Set(rolesToPlace(newest).filter((role) => !unknownPlaces.includes(unknownPlaceKey(role))));
  // Most useful first: what you did, then where (it fills the map), then the detail.
  const gaps: Array<{ verb: string; end?: string; place?: boolean; lacks: (role: WorkMapRole) => boolean }> = [
    {
      verb: "Write what you did for",
      lacks: (role: WorkMapRole) =>
        !(
          role.details.summary.trim() ||
          role.achievements.find((line) => line.trim())?.trim() ||
          role.description.trim()
        ),
    },
    {
      verb: "Put",
      end: " on the map",
      // Their places are already written, so one click does it.
      place: true,
      lacks: (role: WorkMapRole) => placeable.has(role),
    },
    { verb: "Add a workplace to", lacks: (role: WorkMapRole) => !roleHasPlace(role) && !placeable.has(role) },
    { verb: "Add skills to", lacks: (role: WorkMapRole) => role.details.skills.length === 0 },
    { verb: "Add a photo to", lacks: (role: WorkMapRole) => !roleCoverPhoto(role.media) },
    { verb: "Add milestones to", lacks: (role: WorkMapRole) => role.details.milestones.length === 0 },
  ];
  return [
    ...check,
    ...gaps.flatMap((gap) => {
      const lacking = newest.filter(gap.lacks);
      if (lacking.length === 0) return [];
      return [
        {
          // One role is named; "1 role" makes the owner work out which.
          label: `${gap.verb} ${lacking.length === 1 ? roleName(lacking[0]) : `${lacking.length} roles`}${gap.end ?? ""}`,
          roleId: lacking[0].id,
          place: gap.place,
        },
      ];
    }),
  ];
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

function roleHasPlace(role: WorkMapRole): boolean {
  return role.locations.some(
    (location) => Number.isFinite(location.latitude) && Number.isFinite(location.longitude),
  );
}

/** How many next steps show before "Show all". */
const FIRST_STEPS = 3;

/** What to add next, most useful first. Gone once nothing is missing. */
function NextSteps({
  steps,
  onSelect,
  onPlaced,
}: {
  steps: StoryGap[];
  onSelect: (id: string) => void;
  onPlaced: (unknown: string[]) => void;
}) {
  const [all, setAll] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [note, setNote] = useState("");
  const listId = useId();

  async function placeRoles() {
    if (placing) return;
    setPlacing(true);
    setNote("");
    try {
      const response = await fetch("/api/work-map/place-roles", { method: "POST" });
      if (!response.ok) throw new Error("place-roles");
      const result = (await response.json()) as { placed: string[]; unknown: string[]; failed: string[] };
      if (result.failed.length > 0) setNote("Some places couldn't be looked up. Check your connection and try again.");
      else if (result.unknown.length > 0) setNote("Some places weren't found. Open the role to add its workplace.");
      onPlaced(result.unknown);
    } catch {
      setNote("The places couldn't be looked up. Try again.");
    } finally {
      setPlacing(false);
    }
  }

  if (steps.length === 0) return null;
  return (
    <section className="home-story-panel home-story-gaps" aria-label="Next steps">
      <header>
        <h2>Next steps</h2>
        {steps.length > FIRST_STEPS ? (
          <button type="button" className="home-story-gaps-all" aria-expanded={all} aria-controls={listId} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${steps.length}`}
          </button>
        ) : null}
      </header>
      <ul id={listId}>
        {(all ? steps : steps.slice(0, FIRST_STEPS)).map((gap) => (
          <li key={gap.label}>
            <button
              type="button"
              aria-disabled={gap.place && placing ? true : undefined}
              onClick={() => (gap.place ? void placeRoles() : onSelect(gap.roleId))}
            >
              <span>{gap.place && placing ? "Finding places…" : gap.label}</span>
              {gap.place ? (
                <MapPin className="home-story-gap-go" size={14} aria-hidden="true" />
              ) : (
                <span className="home-story-gap-go" aria-hidden="true">›</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <p className="home-story-gaps-note" role="status">
        {note}
      </p>
    </section>
  );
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
      </div>
      <figcaption>Your timeline and map fill in here as you add jobs.</figcaption>
    </figure>
  );
}
