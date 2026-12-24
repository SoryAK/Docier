import { hour12, type TimeFormat } from "@core/clock";
import { useTimeFormat } from "./time-format";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { roleHistory, roleHistoryEntry, type RoleHistoryFilter, type RoleHistoryItem, type RoleHistoryKind } from "@core/role-history";
import { roleNextShift } from "@core/shift-week";
import type { WorkMapMoment, WorkMapRole } from "@core/work-map";
import { ChevronDown, Search, X } from "lucide-react";
import { useShifts } from "./use-shifts";
import "./role-view.css";

const KIND_LABEL: Record<RoleHistoryKind | "now" | "shift", string> = {
  start: "Start",
  end: "Left",
  milestone: "Milestone",
  event: "Event",
  note: "Note",
  achievement: "Achievement",
  person: "People",
  edit: "Change",
  now: "Now",
  shift: "Next shift",
};

const BLOCK_LABEL: Record<string, string> = {
  "changed-since": "It can't be undone: what it changed was changed again since.",
  undone: "This change was undone.",
  "log-only": "This change is only recorded here; it can't be undone from here.",
};

type ListKey = "notes" | "milestones" | "events";
type Entry = RoleHistoryItem | { kind: "now" | "shift"; id: string; text: string; date: string; month: string; label?: string };
export type HistoryTarget = { kind: "achievement" | "person" | "overview" | "shifts"; id: string };

const labelOf = (entry: Entry) => ("label" in entry && entry.label) || KIND_LABEL[entry.kind];

function editTime(at: string, format: TimeFormat): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", hour12: hour12(format) });
}

/**
 * A job's history, as a card on its page: what's live now, then its years, each
 * entry opening in a window about it. Notes and milestones are added at the bottom.
 */
export function RoleHistoryCard({
  role,
  onSaved,
  onSelect,
  openRequest = null,
  refreshKey,
}: {
  role: WorkMapRole;
  onSaved: () => void;
  /** Shows an entry in the job: an achievement, a person, or the job's overview. */
  onSelect: (target: HistoryTarget) => void;
  /** An entry picked elsewhere (Activity), to open here. */
  openRequest?: { id: string; nonce: number } | null;
  /** Changes when the page is refreshed or a shift is saved, so the shifts are read again. */
  refreshKey?: unknown;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<RoleHistoryFilter>("all");
  const [order, setOrder] = useState<"newest" | "oldest">("newest");
  const [closedYears, setClosedYears] = useState<Set<string>>(new Set());
  const [kind, setKind] = useState<"note" | "milestone">("note");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState<Entry | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const shifts = useShifts(`${role.id}:${String(refreshKey ?? "")}`, role.id);
  const timeFormat = useTimeFormat();
  // The shift line counts down, and turns to On shift when the shift starts.
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const years = useMemo(() => roleHistory(role, { filter, query, order }), [role, filter, query, order]);
  const total = useMemo(() => roleHistory(role).reduce((sum, year) => sum + year.items.length, 0), [role]);
  const name = role.organization.trim() || role.title.trim() || "Untitled";
  const summary = role.details.summary?.trim() ?? "";
  const needle = query.trim().toLowerCase();
  // What is live: the job itself, then its shift running now or next within a week.
  const nextShift = role.isCurrent ? roleNextShift(shifts, role.id, clock, timeFormat) : null;
  const now: Entry[] =
    role.isCurrent && filter === "all"
      ? [
          { kind: "now" as const, id: `${role.id}:now`, text: summary || role.title.trim() || name, date: "", month: "" },
          ...(nextShift ? [{ kind: "shift" as const, id: `${role.id}:shift`, label: nextShift.label, text: nextShift.text, date: "", month: "" }] : []),
        ].filter((item) => !needle || item.text.toLowerCase().includes(needle))
      : [];

  // A different job starts fresh, every year open.
  useEffect(() => {
    setQuery("");
    setFilter("all");
    setOrder("newest");
    setDraft("");
    setMessage("");
    setClosedYears(new Set());
    closeEntry();
    // Only when the job changes, not on every save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role.id]);

  // An entry picked in Activity opens here.
  useEffect(() => {
    if (!openRequest) return;
    const found = roleHistoryEntry(role, openRequest.id);
    if (found) openEntry(found);
    // Only a new request should open it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest]);

  // The open entry follows saves, so an undone change says so.
  const shown: Entry | null = open
    ? open.kind === "now" || open.kind === "shift"
      ? open
      : (roleHistoryEntry(role, open.id) ?? open)
    : null;

  function openEntry(entry: Entry) {
    setOpen(entry);
    setMessage("");
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }
  function closeEntry() {
    dialogRef.current?.close();
  }

  function toggleYear(year: string) {
    setClosedYears((current) => {
      const next = new Set(current);
      if (next.has(year)) next.delete(year);
      else next.add(year);
      return next;
    });
  }

  // The lists a save just wrote, as the app saved them, until the job as given shows them. The next
  // save builds on them, so a second change made before the job is read again (or when that read
  // fails, or a read begun before the save arrives) keeps the first.
  const savedLists = useRef<{ roleId: string; lists: Partial<Record<ListKey, WorkMapMoment[]>> } | null>(null);
  const keptLists = () => (savedLists.current?.roleId === role.id ? savedLists.current.lists : {});
  // After an undo (or one whose outcome is unknown), the job whose lists must be read before another is written.
  const unread = useRef<string | null>(null);
  // Once the job shows a list as it was written, that list is the job's own again.
  useEffect(() => {
    const saved = savedLists.current;
    if (!saved) return;
    if (saved.roleId !== role.id) {
      savedLists.current = null;
      return;
    }
    for (const key of Object.keys(saved.lists) as ListKey[]) {
      if (sameList(saved.lists[key] ?? [], role.details[key] ?? [])) delete saved.lists[key];
    }
  }, [role]);

  async function putDetails(body: Partial<Record<ListKey, WorkMapMoment[]>>, failure: string): Promise<boolean> {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/work-map/roles/${encodeURIComponent(role.id)}/details`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setMessage(`${failure} Try again.`);
        return false;
      }
      const saved = ((await response.json().catch(() => null)) as { details?: Partial<Record<ListKey, WorkMapMoment[]>> } | null)?.details;
      const written = Object.fromEntries(
        (Object.keys(body) as ListKey[]).map((key) => [key, saved?.[key] ?? body[key]]),
      ) as Partial<Record<ListKey, WorkMapMoment[]>>;
      const before = savedLists.current?.roleId === role.id ? savedLists.current.lists : {};
      savedLists.current = { roleId: role.id, lists: { ...before, ...written } };
      onSaved();
      return true;
    } catch {
      setMessage(`${failure} Check your connection and try again.`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const keyOf = (which: "note" | "milestone" | "event"): ListKey => (which === "note" ? "notes" : which === "milestone" ? "milestones" : "events");
  const listOf = (which: "note" | "milestone" | "event"): WorkMapMoment[] => keptLists()[keyOf(which)] ?? role.details[keyOf(which)] ?? [];

  /** Reads the job's lists again when an undo left them unknown, so no list is written from an older copy. */
  async function ready(failure: string): Promise<boolean> {
    if (unread.current !== role.id) return true;
    setBusy(true);
    try {
      const response = await fetch("/api/work-map");
      const fresh = response.ok ? ((await response.json()) as { roles: WorkMapRole[] }).roles.find((item) => item.id === role.id) : undefined;
      if (!fresh) throw new Error("not read");
      savedLists.current = {
        roleId: role.id,
        lists: { notes: fresh.details.notes ?? [], milestones: fresh.details.milestones ?? [], events: fresh.details.events ?? [] },
      };
      unread.current = null;
      return true;
    } catch {
      setMessage(failure);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const unreadFailure = "This job couldn't be read again since the undo, so nothing was saved. Check your connection and try again.";

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    if (!(await ready(unreadFailure))) return;
    const entry = { date: today(), title: text, detail: "", isPublic: kind === "milestone" };
    if (await putDetails({ [keyOf(kind)]: [...listOf(kind), entry as WorkMapMoment] }, `The ${kind} could not be saved.`)) {
      setDraft("");
      setClosedYears((current) => {
        const next = new Set(current);
        next.delete(today().slice(0, 4));
        return next;
      });
    }
  }

  /** Saves a note or milestone with the same fields it was added with: its kind and its text. */
  async function save(from: "note" | "milestone", id: string, to: "note" | "milestone", text: string) {
    if (!(await ready(unreadFailure))) return;
    const item = listOf(from).find((moment) => moment.id === id);
    if (!item || !text.trim()) return;
    // The window edits the text the row shows: the title, or the detail when there's no title. The other is kept.
    const changed = item.title.trim() ? { ...item, title: text.trim() } : { ...item, detail: text.trim() };
    const body =
      from === to
        ? { [keyOf(from)]: listOf(from).map((moment) => (moment.id === id ? changed : moment)) }
        : { [keyOf(from)]: listOf(from).filter((moment) => moment.id !== id), [keyOf(to)]: [...listOf(to), changed] };
    if (await putDetails(body, `The ${from} could not be saved.`)) closeEntry();
  }

  async function remove(which: "note" | "milestone" | "event", id: string) {
    if (!window.confirm(`Remove this ${which}?`)) return;
    if (!(await ready(unreadFailure))) return;
    if (await putDetails({ [keyOf(which)]: listOf(which).filter((item) => item.id !== id) }, `The ${which} could not be removed.`)) closeEntry();
  }

  async function undo(editId: string) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/work-map/roles/${encodeURIComponent(role.id)}/edits/${encodeURIComponent(editId)}/undo`, { method: "POST" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setMessage(body.error === "changed-since" ? BLOCK_LABEL["changed-since"]! : "That change could not be undone. Try again.");
        onSaved();
        return;
      }
      // An undo may put back other lists than the ones just saved, so the next save builds on the job as read now.
      unread.current = role.id;
      onSaved();
      await ready("The change was undone, but this job couldn't be read again. Check your connection before changing its notes.");
    } catch {
      // Whether the undo happened isn't known, so the lists are read again before the next save.
      unread.current = role.id;
      setMessage("That change could not be undone. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  // Only notes, milestones and events saved as such change here; promotions and raises show as milestones but live elsewhere.
  const ownKind = (entry: Entry): "note" | "milestone" | "event" | null =>
    entry.kind === "note" || entry.kind === "milestone" || entry.kind === "event"
      ? listOf(entry.kind).some((item) => item.id === entry.id)
        ? entry.kind
        : null
      : null;

  const searching = needle.length > 0;
  const nothingYet = total === 0 && now.length === 0 && !searching && filter === "all";

  return (
    <section className="role-ws-card role-ws-history" aria-labelledby={`${role.id}-history`}>
      <div className="role-view-section-head">
        <h2 id={`${role.id}-history`}>History</h2>
        {total ? <span className="role-ws-count">{total}</span> : null}
      </div>

      <div className="role-history-tools">
        <label className="role-history-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            placeholder="Search…"
            aria-label={`Search the history of ${name}`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <select aria-label="Show" value={filter} onChange={(event) => setFilter(event.target.value as RoleHistoryFilter)}>
          <option value="all">All</option>
          <option value="edit">Changes</option>
          <option value="note">Notes</option>
          <option value="milestone">Milestones</option>
          <option value="event">Events</option>
          <option value="achievement">Achievements</option>
          <option value="person">People</option>
        </select>
        <select aria-label="Order" value={order} onChange={(event) => setOrder(event.target.value as "newest" | "oldest")}>
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
        </select>
      </div>

      <div className="role-history-list">
        {nothingYet ? (
          <div className="role-history-empty">
            <b>Nothing here yet</b>
            <span>As you change this job, it&apos;s recorded here. Add a note or a milestone below to start its story.</span>
          </div>
        ) : years.length === 0 && now.length === 0 ? (
          <p className="role-view-empty">{searching ? `Nothing matches “${query.trim()}”.` : "Nothing of this kind yet."}</p>
        ) : (
          <>
            {now.length ? (
              <Group id="now" title="Now" label="Today" count={now.length} closed={!searching && closedYears.has("now")} onToggle={toggleYear}>
                {now.map((entry) => (
                  <Row key={entry.id} entry={entry} onOpen={openEntry} />
                ))}
              </Group>
            ) : null}
            {years.map((year) => (
              <Group
                key={year.year}
                id={year.year}
                title={year.year}
                label={year.label}
                count={year.items.length}
                closed={!searching && closedYears.has(year.year)}
                onToggle={toggleYear}
              >
                {year.items.map((item) => (
                  <Row key={`${item.kind}:${item.id}`} entry={item} onOpen={openEntry} />
                ))}
              </Group>
            ))}
          </>
        )}
      </div>

      <form className="role-history-compose" onSubmit={add}>
        <div className="role-history-kinds" role="radiogroup" aria-label="Add a">
          {(["note", "milestone"] as const).map((value) => (
            <button key={value} type="button" role="radio" aria-checked={kind === value} onClick={() => setKind(value)}>
              {value === "note" ? "Note" : "Milestone"}
            </button>
          ))}
        </div>
        <div className="role-history-add">
          <input
            aria-label={`New ${kind}`}
            placeholder={kind === "note" ? "Add a note…" : "Add a milestone…"}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            disabled={busy}
          />
          <button type="submit" className="role-view-ghost" disabled={busy || !draft.trim()}>
            Add
          </button>
        </div>
        {message && !shown ? <p className="role-view-error" role="alert">{message}</p> : null}
      </form>

      <dialog
        ref={dialogRef}
        className="role-history-window"
        aria-label={shown ? `${KIND_LABEL[shown.kind]} · ${name}` : "History entry"}
        onClose={() => {
          setOpen(null);
          setMessage("");
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeEntry();
        }}
      >
        {shown ? (
          <EntryWindow
            key={shown.id}
            entry={shown}
            name={name}
            busy={busy}
            message={message}
            own={ownKind(shown)}
            onClose={closeEntry}
            onUndo={undo}
            onSave={save}
            onRemove={remove}
            onShow={(target) => {
              closeEntry();
              onSelect(target);
            }}
          />
        ) : null}
      </dialog>
    </section>
  );
}

function Group({
  id,
  title,
  label,
  count,
  closed,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  label: string;
  count: number;
  closed: boolean;
  onToggle: (id: string) => void;
  children: React.ReactNode;
}) {
  return (
    <section className="role-history-year">
      <button type="button" aria-expanded={!closed} onClick={() => onToggle(id)}>
        <b>{title}</b>
        {label ? <span>{label}</span> : null}
        <i>
          {count}
          <ChevronDown size={14} aria-hidden="true" className={closed ? undefined : "is-open"} />
        </i>
      </button>
      {closed ? null : <ol>{children}</ol>}
    </section>
  );
}

function Row({ entry, onOpen }: { entry: Entry; onOpen: (entry: Entry) => void }) {
  return (
    <li>
      <small>{entry.month}</small>
      <span className={`role-history-kind is-${entry.kind}`}>{labelOf(entry)}</span>
      <button type="button" className="role-history-text role-history-go" title={entry.text} onClick={() => onOpen(entry)}>
        {entry.text}
      </button>
    </li>
  );
}

/** What an entry is about, with what can be done with it. */
function EntryWindow({
  entry,
  name,
  busy,
  message,
  own,
  onClose,
  onUndo,
  onSave,
  onRemove,
  onShow,
}: {
  entry: Entry;
  name: string;
  busy: boolean;
  message: string;
  own: "note" | "milestone" | "event" | null;
  onClose: () => void;
  onUndo: (editId: string) => void;
  onSave: (from: "note" | "milestone", id: string, to: "note" | "milestone", text: string) => void;
  onRemove: (which: "note" | "milestone" | "event", id: string) => void;
  onShow: (target: HistoryTarget) => void;
}) {
  const timeFormat = useTimeFormat();
  const [kind, setKind] = useState<"note" | "milestone">(own === "milestone" ? "milestone" : "note");
  const [text, setText] = useState(entry.text);
  const when = "edit" in entry && entry.edit ? editTime(entry.edit.at, timeFormat) : [entry.month, entry.date.slice(0, 4)].filter(Boolean).join(" ");
  const editable = own === "note" || own === "milestone";
  const heading = editable ? (kind === "note" ? "Note" : "Milestone") : labelOf(entry);

  let body: React.ReactNode;
  let actions: React.ReactNode;
  if ("edit" in entry && entry.edit) {
    const edit = entry.edit;
    body = (
      <>
        <p className="role-history-window-text">{entry.text}</p>
        {edit.changes?.length ? (
          <table className="role-history-diff">
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Was</th>
                <th scope="col">Now</th>
              </tr>
            </thead>
            <tbody>
              {edit.changes.map((change) => (
                <tr key={change.label}>
                  <th scope="row">{change.label}</th>
                  <td className="is-was">{change.was || "—"}</td>
                  <td>{change.now || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {!edit.canUndo && edit.blocked ? <p className="role-history-window-note">{BLOCK_LABEL[edit.blocked]}</p> : null}
      </>
    );
    actions = edit.canUndo ? (
      <>
        <span className="role-history-window-note">Undo puts back what was there before this save.</span>
        <span className="role-history-window-buttons">
          <button type="button" className="role-view-ghost" onClick={onClose}>Close</button>
          <button type="button" className="role-history-primary" disabled={busy} onClick={() => onUndo(entry.id)}>
            Undo this save
          </button>
        </span>
      </>
    ) : (
      <span className="role-history-window-buttons">
        <button type="button" className="role-view-ghost" onClick={onClose}>Close</button>
      </span>
    );
  } else if (editable) {
    // The fields used to add a note or milestone are the fields used to change it.
    body = (
      <>
        <div className="role-history-kinds" role="radiogroup" aria-label="Kind">
          {(["note", "milestone"] as const).map((value) => (
            <button key={value} type="button" role="radio" aria-checked={kind === value} onClick={() => setKind(value)}>
              {value === "note" ? "Note" : "Milestone"}
            </button>
          ))}
        </div>
        <label className="role-history-window-label" htmlFor={`${entry.id}-text`}>Text</label>
        <textarea id={`${entry.id}-text`} value={text} onChange={(event) => setText(event.target.value)} rows={3} />
      </>
    );
    actions = (
      <>
        <button type="button" className="role-history-danger" disabled={busy} onClick={() => onRemove(own!, entry.id)}>
          Remove
        </button>
        <span className="role-history-window-buttons">
          <button type="button" className="role-view-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="role-history-primary"
            disabled={busy || !text.trim()}
            onClick={() => onSave(own as "note" | "milestone", entry.id, kind, text)}
          >
            Save
          </button>
        </span>
      </>
    );
  } else {
    const target: HistoryTarget =
      entry.kind === "achievement"
        ? { kind: "achievement", id: entry.id }
        : entry.kind === "person"
          ? { kind: "person", id: entry.id.replace(/:confirmed$/, "") }
          : entry.kind === "shift"
            ? { kind: "shifts", id: entry.id }
            : { kind: "overview", id: entry.id };
    body = <p className="role-history-window-text">{entry.text}</p>;
    actions = (
      <>
        {own === "event" ? (
          <button type="button" className="role-history-danger" disabled={busy} onClick={() => onRemove("event", entry.id)}>
            Remove
          </button>
        ) : (
          <span />
        )}
        <span className="role-history-window-buttons">
          <button type="button" className="role-view-ghost" onClick={onClose}>Close</button>
          <button type="button" className="role-history-primary" onClick={() => onShow(target)}>
            {entry.kind === "achievement"
              ? "Open in Achievements"
              : entry.kind === "person"
                ? "Show in Colleagues"
                : entry.kind === "shift"
                  ? "Open shifts"
                  : "Show in the job"}
          </button>
        </span>
      </>
    );
  }

  return (
    <div className="role-history-window-body">
      <div className="role-history-window-head">
        <div>
          <span className={`role-history-kind is-${entry.kind}`}>{[heading, when].filter(Boolean).join(" · ")}</span>
          <h3>{name}</h3>
        </div>
        <button type="button" className="role-history-window-x" aria-label="Close" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {body}
      {message ? <p className="role-view-error" role="alert">{message}</p> : null}
      <div className="role-history-window-foot">{actions}</div>
    </div>
  );
}

/** Whether two lists hold the same entries, field by field, in the same order. */
function sameList(a: WorkMapMoment[], b: WorkMapMoment[]): boolean {
  const flat = (list: WorkMapMoment[]) => JSON.stringify(list.map((item) => [item.id, item.date, item.title, item.detail, item.isPublic]));
  return flat(a) === flat(b);
}

function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
