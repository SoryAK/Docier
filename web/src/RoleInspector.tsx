import { formatHistoryPeriod, formatTenureMonths, tenureMonths } from "@core/career-history";
import { roleHasMapPlace } from "@core/home-workspace";
import type { MapSettings } from "@core/map-settings";
import type { RoleSearchTarget } from "@core/role-search";
import type { WorkMapRole } from "@core/work-map";
import { ArrowUpRight, ChevronDown, Pencil, Plus } from "lucide-react";
import { useId } from "react";
import { CareerMap } from "./CareerMap";
import "./home-workspace.css";

const KIND_LABEL = { job: "Job", internship: "Internship", school: "School" } as const;

/** The role picked on Home, read-only. Every change opens the role in Career History. */
export function RoleInspector({
  role,
  laneLabel,
  settings,
  onOpen,
  onOpenMap,
  folded,
  onFold,
}: {
  role: WorkMapRole;
  laneLabel: string;
  settings: MapSettings | null;
  onOpen: (target?: RoleSearchTarget) => void;
  onOpenMap: () => void;
  /** Folded, the panel is one line: the title and organization. */
  folded: boolean;
  onFold: (folded: boolean) => void;
}) {
  const bodyId = useId();
  const title = role.title.trim() || role.organization.trim() || "Role";
  const period = formatHistoryPeriod(role.startDate, role.endDate, role.isCurrent);
  const length = formatTenureMonths(tenureMonths(role.startDate, role.endDate, role.isCurrent));
  const written = role.locationLabel.trim() || role.locations[0]?.address.trim() || "";
  const place = written || "Not set";
  const highlights = role.achievements.map((item) => item.trim()).filter(Boolean).slice(0, 3);
  const hasPlace = roleHasMapPlace(role);
  const foldedTitle = [role.title.trim(), role.organization.trim()].filter(Boolean).join(" · ") || title;

  return (
    <aside className="home-ws-card home-ws-inspector" aria-label="Selected role">
      <div className={folded ? "home-ws-inspector-top is-folded" : "home-ws-inspector-top"}>
        {folded ? (
          <h2 className="home-ws-inspector-title is-folded">{foldedTitle}</h2>
        ) : (
          <p className="home-ws-inspector-kicker">
            {laneLabel} · {KIND_LABEL[role.kind]}
          </p>
        )}
        <button
          type="button"
          className="home-ws-fold"
          aria-expanded={!folded}
          aria-controls={folded ? undefined : bodyId}
          aria-label={folded ? "Unfold role panel" : "Fold role panel"}
          title={folded ? "Unfold role panel" : "Fold role panel"}
          onClick={() => onFold(!folded)}
        >
          <ChevronDown size={14} aria-hidden="true" className={folded ? "home-ws-fold-icon is-folded" : "home-ws-fold-icon"} />
        </button>
      </div>
      {folded ? null : (
        <>
          <h2 className="home-ws-inspector-title">{title}</h2>
          {role.organization.trim() && role.title.trim() ? <p className="home-ws-inspector-org">{role.organization}</p> : null}
        </>
      )}
      {folded ? null : (
        <div id={bodyId}>
          <dl className="home-ws-inspector-facts">
            <div>
              <dt>Dates</dt>
              <dd>{period || "Not set"}</dd>
            </div>
            {length ? (
              <div>
                <dt>Length</dt>
                <dd>
                  {length}
                  {role.isCurrent ? " and counting" : ""}
                </dd>
              </div>
            ) : null}
            <div>
              <dt>Place</dt>
              <dd>{place}</dd>
            </div>
          </dl>

          <section className="home-ws-inspector-section">
            <div className="home-ws-inspector-head">
              <h3>Highlights</h3>
              <button type="button" className="home-ws-link" aria-label="Add highlight" onClick={() => onOpen({ tab: "achievements" })}>
                <Plus size={13} aria-hidden="true" /> Add
              </button>
            </div>
            {highlights.length ? (
              <ul className="home-ws-inspector-list">
                {highlights.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="home-ws-inspector-note">No highlights yet. What did you do here that you're proud of?</p>
            )}
          </section>

          <section className="home-ws-inspector-section" data-tour="map">
            <div className="home-ws-inspector-head">
              <h3>Place</h3>
              {hasPlace ? (
                <span className="home-ws-inspector-actions">
                  <button type="button" className="home-ws-link" aria-label="Edit place" onClick={() => onOpen({ tab: "overview" })}>
                    Edit
                  </button>
                  <button type="button" className="home-ws-link" onClick={onOpenMap}>
                    Open map
                  </button>
                </span>
              ) : (
                <button type="button" className="home-ws-link" aria-label="Add place" onClick={() => onOpen({ tab: "overview" })}>
                  <Plus size={13} aria-hidden="true" /> Add
                </button>
              )}
            </div>
            {hasPlace ? (
              <div className="home-ws-inspector-map">
                <CareerMap fitKey={role.id} fitMode="pin" onSelect={() => {}} roles={[role]} selectedId={role.id} settings={settings} viewKey="home-inspector" />
              </div>
            ) : (
              <p className="home-ws-inspector-note">{written ? `${written} isn't on the map yet.` : "This role has no place yet."}</p>
            )}
          </section>

          <div className="home-ws-inspector-foot">
            <button type="button" className="home-ws-open" onClick={() => onOpen()}>
              Open in Career History <ArrowUpRight size={14} aria-hidden="true" />
            </button>
            <button type="button" className="home-ws-icon" aria-label="Edit role" title="Edit role" onClick={() => onOpen({ settings: "basics" })}>
              <Pencil size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
