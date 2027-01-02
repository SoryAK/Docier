import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Selector } from "@astryxdesign/core/Selector";
import { Heading } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { VStack } from "@astryxdesign/core/VStack";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import {
  flagIdenticalRoles,
  formatHistoryGist,
  formatHistoryPeriod,
  formatHistoryPlace,
  type CareerHistorySectionKey,
} from "@core/career-history";
import { prepareWorkMapRoleDraft, type WorkMapRole } from "@core/work-map";
import { ArrowLeft, ChevronDown, Plus, SquareCheck } from "lucide-react";
import { readMonthInput } from "@core/month-input";
import { addKindLabel, CareerHistoryAddMenu } from "./CareerHistoryAddMenu";
import type { PlaceHit } from "./place-search";
import { usePlaceSuggestions } from "./use-place-suggestions";
import { GroupInput } from "./GroupInput";
import { useCareerGroups } from "./use-career-groups";
import "./career-history-card.css";

export function CareerHistoryCard({
  revision = 0,
  focusRoleId,
  onOpenRole,
  onBack,
  onImport,
  onAsk,
  onAdded,
  onRemoved,
  onSelectionChange,
  release,
  attach,
  selectedRoleIds,
  onAttachApplied,
  addRequest,
  onAddHandled,
}: {
  revision?: number;
  focusRoleId?: string | null;
  /** The role opened from the list (null to close it). Home shows it beside the list. */
  onOpenRole?: (id: string | null) => void;
  onBack: () => void;
  onImport: () => void;
  onAsk: () => void;
  onAdded?: () => void;
  onRemoved?: (ids: string[]) => void;
  onSelectionChange?: (roles: WorkMapRole[]) => void;
  release?: { id: string; nonce: number } | null;
  attach?: { id: string; nonce: number } | null;
  selectedRoleIds?: readonly string[];
  onAttachApplied?: (nonce: number) => void;
  /** Opens a new job or school to fill in, as from the add menu. */
  addRequest?: { kind: CareerHistorySectionKey; nonce: number } | null;
  /** Called once the add request has opened its form. */
  onAddHandled?: () => void;
}) {
  const [roles, setRoles] = useState<WorkMapRole[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [sort, setSort] = useState<HistorySort>("newest");
  const [listFilter, setListFilter] = useState<HistoryFilter>("all");
  const [moreOpen, setMoreOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selecting, setSelecting] = useState((selectedRoleIds?.length ?? 0) > 0);
  const [checked, setChecked] = useState<Set<string>>(() => new Set(selectedRoleIds ?? []));
  const [removeAsk, setRemoveAsk] = useState<{ ids: string[]; detail: string } | null>(null);
  // Events on Schedule tied to the jobs being removed: kept without the job unless the box is ticked.
  // Null while Schedule is being checked; "failed" when it couldn't be, so no events is never assumed.
  const [eventCount, setEventCount] = useState<number | "failed" | null>(null);
  const [removeEvents, setRemoveEvents] = useState(false);
  const [eventCheck, setEventCheck] = useState(0);
  useEffect(() => {
    setEventCount(null);
    setRemoveEvents(false);
    if (!removeAsk) return;
    let live = true;
    const ids = new Set(removeAsk.ids);
    void fetch("/api/schedule-events")
      .then((response) => {
        if (!response.ok) throw new Error("events");
        return response.json() as Promise<{ events: Array<{ role_id: string | null }> }>;
      })
      .then((body) => {
        if (live) setEventCount(body.events.filter((event) => event.role_id !== null && ids.has(event.role_id)).length);
      })
      .catch(() => {
        if (live) setEventCount("failed");
      });
    return () => {
      live = false;
    };
  }, [removeAsk, eventCheck]);
  const linkedEvents = typeof eventCount === "number" ? eventCount : 0;
  const [removing, setRemoving] = useState(false);
  // The open role stays in the list, marked, while Home shows it beside the list.
  const focusId = focusRoleId ?? null;
  const [note, setNote] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [draftKind, setDraftKind] = useState<CareerHistorySectionKey | null>(null);
  const draftSession = useRef(0);
  const [collapsed, setCollapsed] = useState<Set<string>>(readCollapsedSections);
  const moreRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLDivElement>(null);
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const onAttachAppliedRef = useRef(onAttachApplied);
  onAttachAppliedRef.current = onAttachApplied;

  async function load() {
    const response = await fetch("/api/work-map");
    if (!response.ok) {
      setError("Career history could not be loaded.");
      return;
    }
    const body = (await response.json()) as { roles?: WorkMapRole[] };
    setRoles(body.roles ?? []);
    setError("");
  }

  useEffect(() => {
    void load().finally(() => setReady(true));
  }, [revision]);

  useEffect(() => {
    writeCollapsedSections(collapsed);
  }, [collapsed]);

  useEffect(() => {
    if (!release) return;
    setChecked((current) => {
      if (!current.has(release.id)) return current;
      const next = new Set(current);
      next.delete(release.id);
      return next;
    });
  }, [release]);

  useEffect(() => {
    if (!attach) return;
    setSelecting(true);
    setChecked((current) => {
      if (current.has(attach.id)) return current;
      const next = new Set(current);
      next.add(attach.id);
      return next;
    });
    onAttachAppliedRef.current?.(attach.nonce);
  }, [attach]);

  useEffect(() => {
    if (!ready) return;
    onSelectionChangeRef.current?.(roles.filter((role) => checked.has(role.id)));
  }, [checked, roles, ready]);

  useEffect(() => {
    if (!moreOpen) return;
    function onPointer(event: MouseEvent) {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) setMoreOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMoreOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (!addOpen) return;
    function onPointer(event: MouseEvent) {
      if (addRef.current && !addRef.current.contains(event.target as Node)) setAddOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setAddOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [addOpen]);

  function openDraft(kind: CareerHistorySectionKey) {
    draftSession.current += 1;
    setDraftKind(kind);
  }

  useEffect(() => {
    if (!addRequest) return;
    openDraft(addRequest.kind);
    // Used once: a list rebuilt later (after the preview, say) mustn't open it again.
    onAddHandled?.();
  }, [addRequest?.nonce]);

  function closeDraft() {
    draftSession.current += 1;
    setDraftKind(null);
  }

  async function saveDraft(kind: CareerHistorySectionKey) {
    setNote(`${addKindLabel(kind)} added.`);
    setDraftKind(null);
    await load();
    onAdded?.();
  }

  const ordered = useMemo(
    () =>
      [...roles].sort((a, b) =>
        sort === "newest" ? b.startDate.localeCompare(a.startDate) : a.startDate.localeCompare(b.startDate),
      ),
    [roles, sort],
  );
  const needle = query.trim().toLowerCase();
  const shown = ordered.filter((role) => {
    if (listFilter !== "all" && role.kind !== listFilter) return false;
    if (!needle) return true;
    return `${role.organization} ${role.title} ${formatHistoryPlace(role)}`.toLowerCase().includes(needle);
  });
  const shownIds = shown.map((role) => role.id);
  const identicalExtraIds = useMemo(
    () =>
      [...flagIdenticalRoles(roles).entries()]
        .filter(([, flag]) => flag.count > 1 && !flag.keeper)
        .map(([id]) => id),
    [roles],
  );

  function toggleSection(label: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }

  function stopSelecting() {
    setSelecting(false);
    setChecked(new Set());
    setRemoveAsk(null);
  }

  function toggleChecked(id: string) {
    setRemoveAsk(null);
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectShown(ids: string[]) {
    setRemoveAsk(null);
    setChecked((current) => {
      const next = new Set(current);
      const allOn = ids.length > 0 && ids.every((id) => next.has(id));
      for (const id of ids) {
        if (allOn) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  async function removeChecked(ids: string[]) {
    setRemoving(true);
    const failed: string[] = [];
    for (const id of ids) {
      const response = await fetch(`/api/work-map/roles/${id}${removeEvents && linkedEvents > 0 ? "?events=remove" : ""}`, { method: "DELETE" });
      if (!response.ok) failed.push(id);
    }
    setRemoving(false);
    setRemoveAsk(null);
    setChecked((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (!failed.includes(id)) next.delete(id);
      }
      return next;
    });
    const removed = ids.filter((id) => !failed.includes(id));
    if (focusId && removed.includes(focusId)) onOpenRole?.(null);
    if (removed.length > 0) onRemoved?.(removed);
    setNote(
      failed.length === 0
        ? ids.length === 1
          ? "Role removed."
          : `${ids.length} roles removed.`
        : failed.length === ids.length
          ? "Could not remove those roles."
          : `Removed ${ids.length - failed.length}. ${failed.length} could not be removed.`,
    );
    await load();
  }

  return (
    <div className="pch">
        <div className="pch-view">
          <Toolbar
            className="pch-toolbar"
            label="Career history"
            size="sm"
            dividers={["bottom"]}
            startContent={
              <>
                <button className="pch-back" type="button" aria-label="Back" onClick={onBack}>
                  <Icon icon={ArrowLeft} size="sm" />
                </button>
                <Heading level={4}>Career history</Heading>
              </>
            }
            endContent={
              <>
                <div className="pch-more" ref={moreRef}>
                  <button
                    className="pch-tool"
                    type="button"
                    aria-label="More"
                    aria-haspopup="menu"
                    aria-expanded={moreOpen}
                    onClick={() => {
                      setAddOpen(false);
                      setMoreOpen((open) => !open);
                    }}
                  >
                    <svg className="pch-more-mark" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="6" cy="12" r="1.6" />
                      <circle cx="12" cy="12" r="1.6" />
                      <circle cx="18" cy="12" r="1.6" />
                    </svg>
                  </button>
                  {moreOpen ? (
                    <div className="pch-more-menu" role="menu" aria-label="More">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreOpen(false);
                          onImport();
                        }}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M12 3.5v10" />
                          <path d="m8 9.5 4 4 4-4" />
                          <path d="M5 16.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5" />
                        </svg>
                        Import
                      </button>
                    </div>
                  ) : null}
                </div>
                <button
                  className="pch-tool"
                  type="button"
                  aria-label={selecting ? "Done selecting" : "Select"}
                  aria-pressed={selecting}
                  onClick={() => {
                    if (selecting) stopSelecting();
                    else setSelecting(true);
                  }}
                >
                  <Icon icon={SquareCheck} size="sm" />
                </button>
                <div className="history-tool-group">
                  <div className="history-menu" ref={addRef}>
                    <Button
                      label="New"
                      icon={<Icon icon={Plus} />}
                      isIconOnly
                      aria-keyshortcuts="Control+N"
                      aria-haspopup="menu"
                      aria-expanded={addOpen}
                      onClick={() => {
                        setMoreOpen(false);
                        setAddOpen((open) => !open);
                      }}
                    />
                    {addOpen ? (
                      <CareerHistoryAddMenu
                        onChoose={(kind) => {
                          setAddOpen(false);
                          openDraft(kind);
                        }}
                      />
                    ) : null}
                  </div>
                </div>
              </>
            }
          />
          {selecting && removeAsk ? (
            <div className="pch-confirm" role="group" aria-label="Confirm remove">
              <p className="pch-note">{removeAsk.detail}</p>
              {eventCount === "failed" ? (
                <p className="pch-note" role="status">
                  Schedule couldn't be checked for {removeAsk.ids.length === 1 ? "its" : "their"} events. Removing now keeps any of them,
                  without the job.{" "}
                  <Button label="Check again" variant="ghost" size="sm" onClick={() => setEventCheck((n) => n + 1)} />
                </p>
              ) : linkedEvents > 0 ? (
                <CheckboxInput
                  label={`Also remove ${removeAsk.ids.length === 1 ? "its" : "their"} ${linkedEvents === 1 ? "event" : `${linkedEvents} events`} from Schedule`}
                  value={removeEvents}
                  onChange={setRemoveEvents}
                />
              ) : null}
              <div className="pch-confirm-actions">
                <Button
                  label="Remove"
                  variant="destructive"
                  size="sm"
                  isLoading={removing}
                  isDisabled={eventCount === null}
                  onClick={() => void removeChecked(removeAsk.ids)}
                />
                <Button
                  label="Keep"
                  variant="ghost"
                  size="sm"
                  isDisabled={removing}
                  onClick={() => setRemoveAsk(null)}
                />
              </div>
            </div>
          ) : selecting ? (
            <Toolbar
              className="pch-bulk"
              label="Career history actions"
              size="sm"
              variant="muted"
              dividers={["bottom"]}
              startContent={
                  <>
                    <Badge label={checked.size === 0 ? "Select roles" : `${checked.size} selected`} />
                    <Button
                      label={shownIds.length > 0 && shownIds.every((id) => checked.has(id)) ? "Clear shown" : "Select shown"}
                      variant="ghost"
                      size="sm"
                      isDisabled={shownIds.length === 0}
                      onClick={() => selectShown(shownIds)}
                    />
                    {identicalExtraIds.length > 0 ? (
                      <Button
                        label="Select identical"
                        variant="ghost"
                        size="sm"
                        onClick={() => selectShown(identicalExtraIds)}
                      />
                    ) : null}
                    <Button label="Ask" variant="ghost" size="sm" isDisabled={checked.size === 0} onClick={onAsk} />
                    <Button
                      label="Remove"
                      variant="destructive"
                      size="sm"
                      isDisabled={checked.size === 0}
                      onClick={() => {
                        if (checked.size === 0) return;
                        setRemoveAsk({
                          ids: [...checked],
                          detail:
                            checked.size === 1
                              ? "Remove this role? Its sites and photos on this machine go with it."
                              : `Remove ${checked.size} roles? Their sites and photos on this machine go with them.`,
                        });
                      }}
                    />
                  </>
              }
            />
          ) : null}
          {/* Search and sort wait until there's more than one role to look through. */}
          {roles.length > 1 ? (
          <div className="pch-controls">
            <div className="pch-controls-bar">
              <TextInput
                label="Search career history"
                isLabelHidden
                placeholder="Search..."
                size="sm"
                hasClear
                startIcon={MagnifyingGlassIcon}
                value={query}
                onChange={setQuery}
              />
              <Selector
                label="Filter career history"
                isLabelHidden
                size="sm"
                variant="ghost"
                value={listFilter}
                onChange={(value) => {
                  setListFilter(
                    value === "job" || value === "internship" || value === "school" ? value : "all",
                  );
                }}
                options={[
                  { value: "all", label: "All" },
                  { value: "job", label: "Jobs" },
                  { value: "internship", label: "Internships" },
                  { value: "school", label: "Education" },
                ]}
              />
              <Selector
                label="Sort career history"
                isLabelHidden
                size="sm"
                variant="ghost"
                value={sort}
                onChange={(value) => setSort(value === "oldest" ? "oldest" : "newest")}
                options={[
                  { value: "newest", label: "Newest" },
                  { value: "oldest", label: "Oldest" },
                ]}
              />
            </div>
          </div>
          ) : null}
          {note ? <p className="pch-status">{note}</p> : null}
          {error ? <p className="pch-status">{error}</p> : null}
          <ScrollableArea className="pch-groups pch-frame" label="Roles">
            {groups(shown).map((group) => {
              const open = !collapsed.has(group.label);
              return (
              <section key={group.label}>
                <h3>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => toggleSection(group.label)}
                  >
                    <Icon className="pch-chevron" icon={ChevronDown} size="xsm" />
                    {group.label} ({group.roles.length})
                  </button>
                </h3>
                {open ? (
                <ul>
                  {group.roles.map((role) => (
                    <li key={role.id}>
                      {selecting ? (
                        <div className="pch-entry">
                          <label className="pch-check">
                            <input
                              type="checkbox"
                              checked={checked.has(role.id)}
                              aria-label={`Select ${role.organization || role.title || "Untitled"}`}
                              onChange={() => toggleChecked(role.id)}
                            />
                          </label>
                          <RoleButton role={role} open={role.id === focusId} onOpen={() => onOpenRole?.(role.id)} />
                        </div>
                      ) : (
                        <RoleButton role={role} open={role.id === focusId} onOpen={() => onOpenRole?.(role.id)} />
                      )}
                    </li>
                  ))}
                </ul>
                ) : null}
              </section>
              );
            })}
            {ready && roles.length === 0 ? (
              <div className="pch-start">
                <strong>No jobs or schools yet</strong>
                <p>Your jobs and schools go here, newest first.</p>
                <div className="pch-start-actions">
                  <Button label="Add a job" variant="primary" onClick={() => openDraft("job")} />
                  <Button label="Add a school" variant="secondary" onClick={() => openDraft("school")} />
                </div>
              </div>
            ) : ready && shown.length === 0 ? (
              <p className="pch-empty">No roles match that search or filter.</p>
            ) : null}
          </ScrollableArea>
        </div>
      {draftKind
        ? (() => {
            const draftOpened = draftSession.current;
            return (
              <RoleDraftDialog
                kind={draftKind}
                onClose={closeDraft}
                onSaved={() => {
                  if (draftSession.current !== draftOpened) return;
                  void saveDraft(draftKind);
                }}
              />
            );
          })()
        : null}
    </div>
  );
}

function RoleButton({ role, open, onOpen }: { role: WorkMapRole; open: boolean; onOpen: () => void }) {
  return (
    <button type="button" className={open ? "is-open" : undefined} aria-current={open ? "true" : undefined} onClick={onOpen}>
      <span>
        <strong>
          {role.organization || role.title || "Untitled"}
          {role.isCurrent ? <mark>Current</mark> : null}
        </strong>
        {role.organization && role.title ? <b>{role.title}</b> : null}
        {formatHistoryGist(role) ? <small>{formatHistoryGist(role)}</small> : null}
      </span>
    </button>
  );
}

type HistoryFilter = "all" | "job" | "internship" | "school";
type HistorySort = "newest" | "oldest";

const COLLAPSED_SECTIONS_KEY = "proforna.career-history.collapsed";

const SECTION_KIND: Record<string, Exclude<HistoryFilter, "all">> = {
  Jobs: "job",
  Internships: "internship",
  Education: "school",
};

function readCollapsedSections(): Set<string> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_SECTIONS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === "string" && item in SECTION_KIND));
  } catch {
    return new Set();
  }
}

function writeCollapsedSections(collapsed: Set<string>) {
  try {
    const labels = [...collapsed].filter((label) => label in SECTION_KIND);
    if (labels.length === 0) window.localStorage.removeItem(COLLAPSED_SECTIONS_KEY);
    else window.localStorage.setItem(COLLAPSED_SECTIONS_KEY, JSON.stringify(labels));
  } catch {
    /* ignore quota or private mode */
  }
}

function groups(roles: WorkMapRole[]) {
  return [
    { label: "Jobs", roles: roles.filter((role) => role.kind === "job") },
    { label: "Internships", roles: roles.filter((role) => role.kind === "internship") },
    { label: "Education", roles: roles.filter((role) => role.kind === "school") },
  ].filter((group) => group.roles.length > 0);
}

/** Place, with addresses suggested as you type; choosing one also puts the job on the map. */
export function PlaceInput({
  label = "Place",
  value,
  hits,
  onChange,
  onChoose,
}: {
  label?: string;
  value: string;
  hits: PlaceHit[];
  onChange: (value: string) => void;
  onChoose: (hit: PlaceHit) => void;
}) {
  const id = useId();
  return (
    <div className="pch-place">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={value}
        autoComplete="off"
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-describedby={`${id}-note`}
        placeholder="Start typing a city or an address"
        onChange={(event) => onChange(event.target.value)}
      />
      {hits.length > 0 ? (
        <ul id={`${id}-list`} className="pch-place-list" role="listbox" aria-label="Suggested places">
          {hits.map((hit) => (
            <li key={`${hit.address}-${hit.latitude}`} role="presentation">
              <button type="button" role="option" aria-selected={false} onMouseDown={(event) => event.preventDefault()} onClick={() => onChoose(hit)}>
                {hit.address}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p id={`${id}-note`} className="pch-place-note">Your page shows the city. The exact pin stays private.</p>
    </div>
  );
}

export function RoleDraftDialog({
  kind,
  onClose,
  onSaved,
}: {
  kind: CareerHistorySectionKey;
  onClose: () => void;
  onSaved: () => void;
}) {
  const school = kind === "school";
  const [title, setTitle] = useState("");
  const [organization, setOrganization] = useState("");
  const [careerGroup, setCareerGroup] = useState("");
  const careerGroups = useCareerGroups();
  const [place, setPlace] = useState("");
  // The suggestion chosen for Place, so the job lands on the map; typing again lets it go.
  const [pinned, setPinned] = useState<PlaceHit | null>(null);
  const placeHits = usePlaceSuggestions(pinned && pinned.address === place ? "" : place);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [current, setCurrent] = useState(false);
  const [description, setDescription] = useState("");
  const [achievements, setAchievements] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    const start = readMonthInput(startDate);
    const end = current ? "" : readMonthInput(endDate);
    if (start === null || end === null) {
      setError(`Write the ${start === null ? "start" : "end"} as a month and year, like March 2019.`);
      return;
    }
    const planned = prepareWorkMapRoleDraft({
      kind,
      title,
      organization,
      careerGroup,
      locationLabel: place,
      startDate: start,
      endDate: end,
      isCurrent: current,
      description,
      achievements: achievements.split("\n"),
    });
    if (!planned.ok) {
      setError(school ? "Add a program or a school." : "Add a title or an organization.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/work-map/roles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(planned.value),
      });
      if (!response.ok) {
        setError("That role could not be added.");
        return;
      }
      if (pinned && pinned.address === place) {
        // The role is saved either way; a pin that fails can be placed from the role later.
        const { role } = (await response.json()) as { role: { id: string } };
        await fetch(`/api/work-map/roles/${encodeURIComponent(role.id)}/locations`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            kind: "primary",
            label: organization.trim() || pinned.label,
            address: pinned.address,
            latitude: pinned.latitude,
            longitude: pinned.longitude,
          }),
        }).catch(() => undefined);
      }
      onSaved();
    } catch {
      setError("That role could not be added.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={520}
      purpose="form"
    >
      <Layout
        padding={4}
        header={
          <DialogHeader
            title={`New ${addKindLabel(kind).toLowerCase()}`}
            onOpenChange={onClose}
            hasDivider={false}
          />
        }
        content={
          <LayoutContent label={`New ${addKindLabel(kind).toLowerCase()}`}>
            <VStack gap={3}>
              {error ? (
                <Banner status="error" title={error} container="section" collapsible={false} role="alert" />
              ) : null}
              <TextInput
                label={school ? "Program" : "Title"}
                description={school ? "A program or a school is enough to start." : "A title or an organization is enough to start."}
                value={title}
                onChange={setTitle}
              />
              <TextInput
                label={school ? "School" : "Organization"}
                value={organization}
                onChange={setOrganization}
              />
              <GroupInput value={careerGroup} groups={careerGroups} onChange={setCareerGroup} />
              <PlaceInput value={place} hits={placeHits} onChange={setPlace} onChoose={(hit) => {
                setPinned(hit);
                setPlace(hit.address);
              }} />
              <TextInput
                label="Start"
                value={startDate}
                placeholder="e.g. March 2019"
                onChange={setStartDate}
              />
              <CheckboxInput
                label={school ? "I study here now" : "I work here now"}
                value={current}
                onChange={setCurrent}
              />
              {current ? null : (
                <TextInput
                  label="End"
                  value={endDate}
                  placeholder="e.g. June 2022"
                  onChange={setEndDate}
                />
              )}
              <TextArea
                label={school ? "What it involved" : "What the role involved"}
                value={description}
                onChange={setDescription}
              />
              <TextArea
                label="Achievements"
                description="One on each line."
                value={achievements}
                onChange={setAchievements}
              />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} vAlign="center">
              <Button label="Cancel" variant="secondary" isDisabled={saving} onClick={onClose} />
              <Button label="Add" variant="primary" isDisabled={saving} onClick={() => void save()} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
