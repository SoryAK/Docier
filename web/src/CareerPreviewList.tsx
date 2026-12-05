import { useMemo, useState } from "react";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Selector } from "@astryxdesign/core/Selector";
import { Heading } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { formatHistoryGist, groupCareerHistory, searchCareerHistory, sortCareerHistory } from "@core/career-history";
import { previewHistory } from "@core/career-preview";
import { previewRoleMark } from "@core/work-map";
import { useCareerPreview } from "./CareerPreviewData";
import "./career-history-card.css";
import "./work-map.css";

/**
 * Career History as a visitor would see it: drawn from the publish copy, with
 * the choice of whose view, the skills and the tools the page carries.
 */
export function CareerPreviewList() {
  const preview = useCareerPreview();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const snapshot = preview?.viewSnapshot ?? null;
  const history = useMemo(() => (snapshot ? previewHistory(snapshot) : []), [snapshot]);
  const groups = useMemo(() => groupCareerHistory(sortCareerHistory(searchCareerHistory(history, query), sort)), [history, query, sort]);
  if (!preview) return null;
  const { audience, setAudience, selectedId, setSelectedId } = preview;
  const owner = audience === "preview";
  const full = preview.snapshot;
  const withheldSite = full?.roles.some((role) => role.locations.some((location) => !location.isPublic)) ?? false;
  const coarse = full ? !preview.exactLocations && full.roles.some((role) => role.locations.some((location) => location.isPublic)) : false;
  const shown = groups.reduce((count, group) => count + group.items.length, 0);

  return (
    <div className="pch career-preview-list">
      <div className="pch-view">
        <Toolbar
          className="pch-toolbar"
          label="Career history preview"
          size="sm"
          dividers={["bottom"]}
          startContent={<Heading level={4}>Career History</Heading>}
          endContent={
            <div className="preview-audience" role="group" aria-label="Who this preview is for">
              <button type="button" aria-pressed={owner} onClick={() => setAudience("preview")}>
                Your preview
              </button>
              <button type="button" aria-pressed={!owner} onClick={() => setAudience("recruiter")}>
                Recruiter
              </button>
            </div>
          }
        />
        {owner && full ? (
          <p className="pch-status work-map-preview-note">
            Local preview. Nothing has been published.
            {preview.publishable ? "" : " Visibility is private, so Publish will not send this."}
            {withheldSite ? " A dashed pin stays off your page; the page shows its city." : ""}
            {coarse ? " An included site uses a coarser pin in a publication." : ""}
          </p>
        ) : null}
        {preview.leftOut ? (
          <p className="pch-status" role="status">
            {preview.leftOut}
          </p>
        ) : null}
        {preview.error ? (
          <p className="pch-status" role="alert">
            {preview.error}
          </p>
        ) : null}
        {snapshot ? (
          <>
            {/* Search and sort wait until there's more than one role, as on Career History. */}
            {snapshot.roles.length > 1 ? (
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
            <ScrollableArea className="pch-groups pch-frame" label="Roles">
              {groups.map((group) => (
                <section key={group.key}>
                  <h3>
                    {group.label} ({group.items.length})
                  </h3>
                  <ul>
                    {group.items.map((item) => {
                      const source = snapshot.roles.find((role) => role.id === item.id);
                      const open = item.id === selectedId;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            className={open ? "is-open" : undefined}
                            aria-current={open ? "true" : undefined}
                            onClick={() => setSelectedId(open ? null : item.id)}
                          >
                            <span>
                              <strong>
                                {item.organization || item.title || "Untitled"}
                                {item.isCurrent ? <mark>Current</mark> : null}
                              </strong>
                              {item.organization && item.title ? <b>{item.title}</b> : null}
                              {formatHistoryGist(item) ? <small>{formatHistoryGist(item)}</small> : null}
                              {owner && source ? <small className="preview-role-mark">{previewRoleMark(source.locations)}</small> : null}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              {snapshot.roles.length === 0 ? <p className="pch-empty">No career history is on this page.</p> : null}
              {snapshot.roles.length > 0 && shown === 0 ? <p className="pch-empty">No roles match that search.</p> : null}
              {snapshot.sections.includes("skills") && snapshot.skills.length > 0 ? (
                <section aria-label="Skills">
                  <h3>Skills</h3>
                  <p className="work-map-preview-skills">{snapshot.skills.join(" · ")}</p>
                </section>
              ) : null}
              {snapshot.sections.includes("tools") && (snapshot.tools ?? []).length > 0 ? (
                <section aria-label="Tools" className="work-map-preview-tools">
                  <h3>Tools</h3>
                  <ul>
                    {(snapshot.tools ?? []).map((tool) => (
                      <li key={tool.id}>
                        {tool.photoUrl ? <img src={tool.photoUrl} alt={tool.name} /> : null}
                        <div>
                          <strong>{tool.name}</strong>
                          {tool.makerModel ? <small>{tool.makerModel}</small> : null}
                          {tool.facts.map((fact) => (
                            <small key={fact.label}>
                              {fact.label}: {fact.value}
                            </small>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </ScrollableArea>
          </>
        ) : null}
      </div>
    </div>
  );
}
