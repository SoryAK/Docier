import type { RoleSearchTarget } from "@core/role-search";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { formatHistoryPeriod } from "@core/career-history";
import { careerGroupKey } from "@core/career-groups";
import { careerOverview, overviewGroups, overviewOrganizations } from "@core/career-overview";
import { homeNextSteps, type HomeStepSetAside } from "@core/home-next-steps";
import { roleHasMapPlace } from "@core/home-workspace";
import type { MapSettings } from "@core/map-settings";
import type { WorkMapRole } from "@core/work-map";
import { ActivityCard } from "./ActivityCard";
import { CareerMap } from "./CareerMap";
import { WorkspaceTimeline } from "./WorkspaceTimeline";
import "./home-workspace.css";
import "./career-history-workspace.css";

type Kind = WorkMapRole["kind"];
type View = "timeline" | "groups" | "organizations";

const KIND_WORDS: Record<Kind, [string, string]> = {
  job: ["job", "jobs"],
  internship: ["internship", "internships"],
  school: ["school", "schools"],
};

const NEW_GROUP = "\u0000new";

function count(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** "a, b and c" */
function joined<T>(items: T[], render: (item: T, index: number) => ReactNode) {
  return items.map((item, index) => (
    <span key={index}>
      {index === 0 ? "" : index === items.length - 1 ? " and " : ", "}
      {render(item, index)}
    </span>
  ));
}

function localIsoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The years a set of roles covers, as "2015 – now". */
function span(list: WorkMapRole[]): string {
  const starts = list.map((role) => role.startDate).filter(Boolean).sort();
  if (starts.length === 0) return "";
  const current = list.some((role) => role.isCurrent);
  const ends = list.map((role) => role.endDate).filter(Boolean).sort();
  return formatHistoryPeriod(starts[0]!, current ? "" : (ends.at(-1) ?? ""), current);
}

type Publication = { settings: Record<string, unknown> & { hiddenGroups?: string[] }; updatedAt: string | null };

/** Career History with no role open: an overview of everything you've done, to work on in place, with the map beside it. */
export function CareerHistoryWorkspace({
  roles,
  now,
  settings,
  setAsides,
  unknownPlaces,
  onOpenRole,
  onOpenAt,
  onOpenMap,
  onRolesChanged,
  refreshKey,
}: {
  roles: WorkMapRole[];
  now: Date;
  settings: MapSettings | null;
  setAsides: HomeStepSetAside[] | null;
  unknownPlaces: string[];
  /** Opens a role's page. Every pick of a role on this page does this. */
  onOpenRole: (id: string) => void;
  /** Opens a role's page at a place in it: an entry of its History, or its shifts. */
  onOpenAt?: (id: string, target: RoleSearchTarget) => void;
  onOpenMap: () => void;
  /** After roles were changed here, so the page reloads them. */
  onRolesChanged: () => void;
  /** Changes when the page should read again what it shows (the window came back into focus, a shift was saved). */
  refreshKey?: unknown;
}) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [view, setView] = useState<View>("timeline");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [newGroupFor, setNewGroupFor] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [publication, setPublication] = useState<Publication | null>(null);
  const [publicationFailed, setPublicationFailed] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  /** Counts reads and saves of the page settings as they begin. */
  const publicationTurn = useRef(0);
  /** The turn whose answer is showing: only an answer from a later turn may replace it, and a failed read replaces nothing. */
  const shownTurn = useRef(0);

  /** Shows settings that arrived, unless an answer from a later read or save is already showing. */
  function showPublication(turn: number, body: Publication) {
    if (turn <= shownTurn.current) return;
    shownTurn.current = turn;
    setPublication({ settings: body.settings, updatedAt: body.updatedAt });
    setPublicationFailed(false);
  }

  // Read again whenever the page is told to (the window came back into focus), not only at first.
  useEffect(() => {
    let live = true;
    void loadPublication(() => live);
    return () => {
      live = false;
    };
  }, [refreshKey]);

  const counts = useMemo(() => careerOverview(roles, now), [roles, now]);
  const groups = useMemo(() => overviewGroups(roles), [roles]);
  const organizations = useMemo(() => overviewOrganizations(roles), [roles]);
  const byId = useMemo(() => new Map(roles.map((role) => [role.id, role])), [roles]);
  const steps = useMemo(
    () => homeNextSteps(roles, unknownPlaces, setAsides ?? [], localIsoDate(now)),
    [roles, unknownPlaces, setAsides, now],
  );
  const hiddenOnPage = publication?.settings.hiddenGroups ?? [];
  const groupNames = groups.filter((group) => group.key).map((group) => group.label);
  const kindCount = (item: Kind) => (item === "job" ? counts.jobs : item === "internship" ? counts.internships : counts.schools);
  const kinds = (["job", "internship", "school"] as const).filter((item) => kindCount(item) > 0);
  const dimmed = (role: WorkMapRole) => kind !== null && role.kind !== kind;
  const mapRoles = kind ? roles.filter((role) => role.kind === kind) : roles;
  const placed = mapRoles.filter(roleHasMapPlace);

  /** Sends a change; the response when it saved, or null after saying what went wrong. */
  async function call(path: string, init: RequestInit): Promise<Response | null> {
    setProblem(null);
    try {
      const response = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
      if (response.ok) return response;
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      setProblem(
        body.error === "name-taken"
          ? "Another group already has that name."
          : body.error === "name-required"
            ? "Give it a name."
            : body.error === "group-too-long"
              ? "That name is too long for a group."
              : body.error === "revision-stale"
                ? "Your page settings changed somewhere else. Try again."
                : "That didn't save. Try again.",
      );
      return null;
    } catch {
      setProblem("That didn't save. Try again.");
      return null;
    }
  }

  async function moveToGroup(roleId: string, group: string) {
    if (await call(`/api/work-map/roles/${roleId}`, { method: "PUT", body: JSON.stringify({ careerGroup: group }) })) onRolesChanged();
  }

  async function rename(what: "groups" | "organizations", from: string, event: FormEvent) {
    event.preventDefault();
    if (await call(`/api/work-map/${what}/rename`, { method: "POST", body: JSON.stringify({ from, to: draft }) })) {
      setRenaming(null);
      onRolesChanged();
      if (what === "groups") await reloadPublication();
    }
  }

  /** Reads the page settings; until they load, nothing can be shown on or hidden from the page. */
  async function loadPublication(live: () => boolean = () => true) {
    const turn = ++publicationTurn.current;
    const body = await fetch("/api/work-map/settings")
      .then(async (response) => (response.ok ? ((await response.json()) as Publication) : null))
      .catch(() => null);
    if (!live()) return;
    if (body) showPublication(turn, body);
    else if (!publication) setPublicationFailed(true);
  }

  async function reloadPublication() {
    await loadPublication();
  }

  async function togglePage(groupKey: string) {
    if (!publication) return;
    const next = hiddenOnPage.includes(groupKey) ? hiddenOnPage.filter((key) => key !== groupKey) : [...hiddenOnPage, groupKey];
    // The save takes its turn when it is sent, like a read: a read begun after it may have seen a newer change.
    const turn = ++publicationTurn.current;
    const response = await call("/api/work-map/settings", {
      method: "PUT",
      body: JSON.stringify({ ...publication.settings, hiddenGroups: next, updatedAt: publication.updatedAt }),
    });
    // The save itself says what is now saved, so a read that fails after it can't leave the old state showing.
    const saved = response ? ((await response.json().catch(() => null)) as Publication | null) : null;
    // Only a read begun after it that succeeded can have replaced it; a read that failed never does.
    if (saved) showPublication(turn, saved);
    await reloadPublication();
  }

  function startRename(name: string) {
    setRenaming(name);
    setDraft(name);
  }

  function renameForm(what: "groups" | "organizations", name: string) {
    return (
      <form className="ch-rename" onSubmit={(event) => void rename(what, name, event)}>
        <input
          aria-label={`New name for ${name}`}
          value={draft}
          autoFocus
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setRenaming(null);
          }}
        />
        <button type="submit" className="ch-link">Save</button>
        <button type="button" className="ch-link" onClick={() => setRenaming(null)}>Cancel</button>
      </form>
    );
  }

  function moveSelect(role: WorkMapRole) {
    const current = groups.find((group) => group.roleIds.includes(role.id));
    if (newGroupFor === role.id) {
      return (
        <form
          className="ch-rename"
          onSubmit={(event) => {
            event.preventDefault();
            // An empty name would take the role out of its group; that is "No group" in the menu instead.
            if (!draft.trim()) return;
            setNewGroupFor(null);
            void moveToGroup(role.id, draft);
          }}
        >
          <input
            aria-label={`New group for ${role.title || role.organization}`}
            value={draft}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setNewGroupFor(null);
            }}
          />
          <button type="submit" className="ch-link">Add</button>
          <button type="button" className="ch-link" onClick={() => setNewGroupFor(null)}>
            Cancel
          </button>
        </form>
      );
    }
    return (
      <select
        className="ch-move"
        aria-label={`Move ${role.title || role.organization} to`}
        value={current?.key ? current.label : ""}
        onChange={(event) => {
          const value = event.target.value;
          if (value === NEW_GROUP) {
            setDraft("");
            setNewGroupFor(role.id);
          } else void moveToGroup(role.id, value);
        }}
      >
        {groupNames.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
        <option value="">No group</option>
        <option value={NEW_GROUP}>New group…</option>
      </select>
    );
  }

  function roleLine(role: WorkMapRole, withMove: boolean) {
    return (
      <li key={role.id} className={dimmed(role) ? "ch-role is-dimmed" : "ch-role"}>
        <button type="button" className="ch-role-open" onClick={() => onOpenRole(role.id)}>
          <span className="ch-role-title">{role.title || role.organization || "Role"}</span>
          <span className="ch-role-meta">
            {[role.title ? role.organization : "", formatHistoryPeriod(role.startDate, role.endDate, role.isCurrent)].filter(Boolean).join(" · ")}
          </span>
        </button>
        {withMove ? moveSelect(role) : null}
      </li>
    );
  }

  return (
    <div className="home-workspace ch-workspace">
      <h1 className="sr-only">Career History</h1>
      <div className="home-ws-body">
        <div className="home-ws-main">
          <section className="home-ws-card ch-overview" aria-labelledby="ch-overview-title">
            <div className="ch-overview-head">
              <h2 id="ch-overview-title" className="home-ws-title">Overview</h2>
              <SegmentedControl label="Overview view" size="sm" value={view} onChange={(value) => setView(value as View)}>
                <SegmentedControlItem value="timeline" label="Timeline" />
                <SegmentedControlItem value="groups" label="Groups" />
                <SegmentedControlItem value="organizations" label="Organizations" />
              </SegmentedControl>
            </div>
            <p className="ch-caption">
              {counts.tenure ? <span>{counts.tenure} working · </span> : <span>Working · </span>}
              {joined(kinds, (item) => {
                const n = kindCount(item);
                const label = count(n, ...KIND_WORDS[item]);
                return (
                  <button type="button" className="ch-count" aria-pressed={kind === item} onClick={() => setKind(kind === item ? null : item)}>
                    {label}
                  </button>
                );
              })}
              <span> · {count(counts.organizations, "organization", "organizations")}</span>
              {counts.cities > 0 ? <span> · {count(counts.cities, "city", "cities")}</span> : null}
              {kind ? (
                <button type="button" className="ch-link ch-show-all" onClick={() => setKind(null)}>
                  Show all
                </button>
              ) : null}
            </p>
            {problem ? (
              <p className="ch-problem" role="alert">
                {problem}
              </p>
            ) : null}

            {publicationFailed ? (
              <p className="ch-problem" role="alert">
                Your page settings didn't load, so groups can't be shown or hidden on your page yet.{" "}
                <button type="button" className="ch-link" onClick={() => void loadPublication()}>
                  Try again
                </button>
              </p>
            ) : null}

            {view === "timeline" ? (
              <WorkspaceTimeline
                roles={roles}
                now={now}
                selectedId={null}
                onSelect={onOpenRole}
                dimmed={dimmed}
                onMoveToGroup={(id, group) => void moveToGroup(id, group)}
                hiddenOnPage={hiddenOnPage}
                onTogglePage={(key) => void togglePage(key)}
                pageTogglesDisabled={!publication}
              />
            ) : view === "groups" ? (
              <ul className="ch-rows" aria-label="Groups">
                {groups.map((group) => {
                  const list = group.roleIds.map((id) => byId.get(id)!).filter(Boolean);
                  const off = group.key !== "" && hiddenOnPage.includes(group.key);
                  return (
                    <li key={group.key || "none"} className={off ? "ch-row is-off-page" : "ch-row"}>
                      <div className="ch-row-head">
                        {renaming === group.label && group.key ? (
                          renameForm("groups", group.label)
                        ) : (
                          <h3 className="ch-row-title">{group.key ? group.label : "No group yet"}</h3>
                        )}
                        <span className="ch-row-meta">
                          {count(list.length, "role", "roles")}
                          {span(list) ? ` · ${span(list)}` : ""}
                          {off ? " · hidden from your page" : ""}
                        </span>
                        {group.key && renaming !== group.label ? (
                          <span className="ch-row-actions">
                            <button type="button" className="ch-link" aria-label={`Rename ${group.label}`} onClick={() => startRename(group.label)}>
                              Rename
                            </button>
                            <button type="button" className="ch-link" disabled={!publication} onClick={() => void togglePage(careerGroupKey(group.label))}>
                              {off ? "Show on page" : "Hide from page"}
                            </button>
                          </span>
                        ) : null}
                      </div>
                      <ul className="ch-roles">{list.map((role) => roleLine(role, true))}</ul>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <ul className="ch-rows" aria-label="Organizations">
                {organizations.map((organization) => {
                  const list = organization.roleIds.map((id) => byId.get(id)!).filter(Boolean);
                  return (
                    <li key={organization.name} className="ch-row">
                      <div className="ch-row-head">
                        {renaming === organization.name ? (
                          renameForm("organizations", organization.name)
                        ) : (
                          <h3 className="ch-row-title">{organization.name}</h3>
                        )}
                        <span className="ch-row-meta">
                          {count(list.length, "role", "roles")}
                          {span(list) ? ` · ${span(list)}` : ""}
                        </span>
                        {renaming !== organization.name ? (
                          <span className="ch-row-actions">
                            <button type="button" className="ch-link" aria-label={`Rename ${organization.name}`} onClick={() => startRename(organization.name)}>
                              Rename
                            </button>
                          </span>
                        ) : null}
                      </div>
                      <ul className="ch-roles">{list.map((role) => roleLine(role, false))}</ul>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {steps.length > 0 ? (
            <section className="ch-finish" aria-label="Things to finish">
              <p className="ch-finish-line">
                {count(steps.length, "thing", "things")} to finish in your record
                <button type="button" className="ch-link" aria-expanded={showSteps} onClick={() => setShowSteps(!showSteps)}>
                  {showSteps ? "Hide" : "Show"}
                </button>
              </p>
              {showSteps ? (
                <ul className="ch-finish-list">
                  {steps.map((step) => (
                    <li key={step.kind}>
                      <button type="button" className="ch-link" onClick={() => onOpenRole(step.roleId)}>
                        {step.label}
                      </button>
                      <span className="ch-row-meta"> {step.reason}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
        </div>

        <aside className="home-ws-side">
          <section className="home-ws-card ch-map" aria-labelledby="ch-map-title">
            <div className="ch-overview-head">
              <h2 id="ch-map-title" className="home-ws-title">Map</h2>
              <span className="ch-row-meta">{count(counts.cities, "city", "cities")}</span>
              <button type="button" className="ch-link ch-map-open" onClick={onOpenMap}>
                Open the map
              </button>
            </div>
            <div className="ch-map-frame">
              <CareerMap
                emptyNote={placed.length === 0 ? { title: "No places yet.", detail: "Roles with a workplace show up here." } : null}
                fitKey={`career-history:${kind ?? "all"}:${placed.map((role) => role.id).join(",")}`}
                fitMode="visible"
                onSelect={onOpenRole}
                roles={mapRoles}
                selectedId={null}
                settings={settings}
                viewKey="career-history"
              />
            </div>
          </section>
          <ActivityCard
            roles={roles}
            now={now}
            refreshKey={refreshKey}
            onOpen={(id, target) => (target && onOpenAt ? onOpenAt(id, target) : onOpenRole(id))}
          />
        </aside>
      </div>
    </div>
  );
}
