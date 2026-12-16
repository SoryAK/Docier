import { useMemo, useState } from "react";
import { careerActivity, type ActivityItem, type ActivityLens } from "@core/career-activity";
import type { WorkMapRole } from "@core/work-map";
import { Search } from "lucide-react";
import "./activity-card.css";

const LENSES: Array<{ value: ActivityLens; label: string }> = [
  { value: "recent", label: "Recent" },
  { value: "change", label: "Changes" },
  { value: "note", label: "Notes" },
  { value: "milestone", label: "Milestones" },
];

const KIND_LABEL: Record<ActivityItem["kind"], string> = {
  now: "Now",
  start: "Start",
  end: "Left",
  milestone: "Milestone",
  event: "Event",
  note: "Note",
  achievement: "Achievement",
  person: "People",
  edit: "Change",
};

/**
 * Every job's records in one list: what's live now, then each change, note and
 * milestone under the day it happened. A row opens its job, and the entry in it.
 */
export function ActivityCard({
  roles,
  now,
  onOpen,
}: {
  roles: WorkMapRole[];
  now: Date;
  /** Opens the job, and the entry in its History when there is one. */
  onOpen: (roleId: string, entryId: string | null) => void;
}) {
  const [lens, setLens] = useState<ActivityLens>("recent");
  const [query, setQuery] = useState("");
  const [roleId, setRoleId] = useState("");
  const days = useMemo(() => careerActivity(roles, { lens, query, roleId: roleId || null, now }), [roles, lens, query, roleId, now]);
  const named = roles.filter((role) => role.organization.trim() || role.title.trim());

  return (
    <section className="home-ws-card activity-card" aria-labelledby="activity-card-title">
      <h2 id="activity-card-title" className="home-ws-title">Activity</h2>
      <div className="activity-lenses" role="radiogroup" aria-label="Show">
        {LENSES.map((item) => (
          <button key={item.value} type="button" role="radio" aria-checked={lens === item.value} onClick={() => setLens(item.value)}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="activity-tools">
        <label className="activity-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" placeholder="Search…" aria-label="Search activity" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <select aria-label="Job" value={roleId} onChange={(event) => setRoleId(event.target.value)}>
          <option value="">All jobs</option>
          {named.map((role) => (
            <option key={role.id} value={role.id}>
              {role.organization.trim() || role.title.trim()}
            </option>
          ))}
        </select>
      </div>
      <div className="activity-list" tabIndex={0} aria-label="Activity list">
        {days.length === 0 ? (
          <p className="activity-empty">
            {query.trim() || roleId ? "Nothing matches." : roles.length ? "Nothing recorded yet. Changes, notes and milestones show here." : "Add a job, and what you record about it shows here."}
          </p>
        ) : (
          days.map((day) => (
            <section key={day.day} aria-label={day.day}>
              <h3 className="activity-day">{day.day}</h3>
              <ul>
                {day.items.map((item) => (
                  <li key={`${item.roleId}:${item.id}`}>
                    <button type="button" onClick={() => onOpen(item.roleId, item.kind === "now" ? null : item.id)}>
                      <strong>
                        {KIND_LABEL[item.kind]} · {item.organization}
                        {item.stamp ? <span className="activity-stamp"> · {item.stamp}</span> : null}
                      </strong>
                      <span className="activity-text">{item.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </section>
  );
}
