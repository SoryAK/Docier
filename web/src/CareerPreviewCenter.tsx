import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@astryxdesign/core/Icon";
import { formatHistoryPeriod, formatHistoryPlace, formatTenureMonths, presentCareerHistoryStats, tenureMonths } from "@core/career-history";
import { previewChips, previewDates, previewHistory, previewRoles, type PreviewSnapshot } from "@core/career-preview";
import { groupLinkedEvidence, roleCoverPhoto, workSitePublicationNote, type PublishedLinkedEvidence, type PublishedStory } from "@core/work-map";
import { ArrowLeft } from "lucide-react";
import { CareerMap } from "./CareerMap";
import { useCareerPreview } from "./CareerPreviewData";
import { StoryTimeline, storyFeed } from "./HomeCenter";
import "./home-center.css";
import "./work-map.css";

/**
 * The middle of the preview: the page's numbers, timeline, highlights and
 * map, or one job to read. All of it comes from the publish copy.
 */
export function CareerPreviewCenter() {
  const preview = useCareerPreview();
  const [now] = useState(() => new Date());
  const snapshot = preview?.viewSnapshot ?? null;
  const roles = useMemo(() => (snapshot ? previewRoles(snapshot) : []), [snapshot]);
  const stats = useMemo(() => presentCareerHistoryStats(snapshot ? previewHistory(snapshot) : []), [snapshot]);
  const story = useMemo(() => storyFeed(roles), [roles]);
  // The story the owner followed from the top of the page, opened in its job.
  const [openStoryId, setOpenStoryId] = useState<string | null>(null);
  if (!preview) return null;
  const { selectedId, setSelectedId, audience } = preview;
  const selected = snapshot?.roles.find((role) => role.id === selectedId) ?? null;
  // A map with no places would point a visitor at nowhere in particular.
  const featured = featuredStoryOf(snapshot);
  const showMap = (snapshot?.sections.includes("map") ?? false) && roles.some((role) => role.locations.length > 0);

  return (
    <div className="home-center">
      <main className="home-stage home-center-live" aria-label="Career page preview">
        <div className="home-center-stage">
          <div className="home-story-layout is-preview">
            {!snapshot ? (
              <p className="home-center-empty">{preview.error || "Loading the preview…"}</p>
            ) : selected ? (
              <div className="home-role">
                <PreviewJob
                  role={selected}
                  exactLocations={preview.exactLocations}
                  showSiteNotes={audience === "preview"}
                  tools={(snapshot.tools ?? []).filter((tool) => tool.roleIds.includes(selected.id)).map((tool) => tool.name)}
                  openStoryId={openStoryId}
                  allRoles={snapshot.roles}
                  onBack={() => {
                    setOpenStoryId(null);
                    setSelectedId(null);
                  }}
                />
              </div>
            ) : roles.length === 0 ? (
              <p className="home-center-empty career-preview-empty">Nothing is on your page yet. Add your first job and it shows here.</p>
            ) : (
              <div className={stats.miles > 0 ? "home-story" : "home-story has-three-stats"}>
                <article className="home-story-stat">
                  <span>Jobs</span>
                  <strong>{story.jobs}</strong>
                </article>
                <article className="home-story-stat">
                  <span>Tenure</span>
                  <strong>{stats.tenure || "—"}</strong>
                </article>
                {stats.miles > 0 ? (
                  <article className="home-story-stat">
                    <span>Miles traveled</span>
                    <strong>{stats.miles}</strong>
                  </article>
                ) : null}
                <article className="home-story-stat">
                  <span>Cities</span>
                  <strong>{stats.cities}</strong>
                </article>
                {roles.length > 0 ? (
                  <>
                    {featured ? (
                      <section className="home-story-panel home-story-featured" aria-label="Featured story">
                        <h2>Featured story</h2>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenStoryId(featured.story.achievementId);
                            setSelectedId(featured.role.id);
                          }}
                        >
                          <strong>{featured.story.title || featured.story.statement}</strong>
                          <span>{storyLead(featured.story)}</span>
                          <span>
                            {featured.story.statement} · {[featured.role.title, featured.role.organization].filter(Boolean).join(" at ")}
                          </span>
                        </button>
                      </section>
                    ) : null}
                    <section className="home-story-panel home-story-timeline" aria-label="Career timeline">
                      <h2>Career timeline</h2>
                      <StoryTimeline roles={roles} now={now} onSelect={setSelectedId} />
                    </section>
                    <section className="home-story-panel home-story-highlights" aria-label="Highlights">
                      <h2>Highlights</h2>
                      <ul>
                        {story.highlights.map((item) => (
                          <li key={item.id}>
                            <button type="button" onClick={() => setSelectedId(item.id)}>
                              <strong>{item.title}</strong>
                              {item.line ? <span>{item.line}</span> : null}
                              {item.text ? <span>{item.text}</span> : null}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  </>
                ) : null}
                {showMap ? (
                  <section className="home-story-panel home-story-mapcard career-preview-map" aria-label="Map">
                    <h2>Map</h2>
                    <div className="home-story-map">
                      <CareerMap
                        exactLocations={preview.exactLocations}
                        fitKey={`preview:${audience}`}
                        home={null}
                        onSelect={setSelectedId}
                        publicationMarks={audience === "preview"}
                        roles={roles}
                        selectedId={selectedId}
                        settings={preview.mapSettings}
                        suppressEmpty
                        viewKey={audience === "recruiter" ? "recruiter-sites" : "preview-sites"}
                      />
                    </div>
                  </section>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

type PreviewRole = PreviewSnapshot["roles"][number];

/** One job as a visitor reads it. Nothing here can be changed. */
function PreviewJob({
  role,
  exactLocations,
  showSiteNotes,
  tools,
  openStoryId,
  allRoles,
  onBack,
}: {
  role: PreviewRole;
  exactLocations: boolean;
  showSiteNotes: boolean;
  /** Names of the page's tools used at this job. */
  tools: string[];
  /** A story to open and bring into view, when the owner arrived from the featured one. */
  openStoryId: string | null;
  allRoles: PreviewRole[];
  onBack: () => void;
}) {
  const dates = previewDates(role);
  const place =
    role.place ||
    formatHistoryPlace({
      organization: role.organization,
      locationLabel: "",
      locations: role.locations.map((location) => ({ address: location.address })),
    });
  const period = formatHistoryPeriod(dates.startDate, dates.endDate, dates.isCurrent);
  const tenure = role.kind === "school" ? "" : formatTenureMonths(tenureMonths(dates.startDate, dates.endDate, dates.isCurrent));
  const story = role.description.trim();
  const sites = role.locations.map((location) => ({
    id: location.id,
    place: location.address || role.place,
    note: workSitePublicationNote({ isPublic: location.isPublic, exactLocations }),
  }));
  const chips = previewChips(role);
  const cover = roleCoverPhoto(role.media);
  const media = role.media.filter((item) => item.id !== cover?.id);
  const evidence = groupLinkedEvidence(role.achievements, role.linkedEvidence);
  // Pages published before stories existed have none.
  const stories = role.stories ?? [];
  const sameLine = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const ownStory = (statement: string) => stories.find((item) => !item.fromRoleId && sameLine(item.statement, statement));
  // A story from another job has no line of its own here, so it gets one after the others.
  const alsoHere = stories.filter((item) => item.fromRoleId || !evidence.achievements.some((line) => sameLine(line.statement, item.statement)));

  return (
    <section className="preview-reading career-preview-job" aria-label={`${role.title || "Role"} preview`}>
      <button type="button" className="home-center-back" onClick={onBack}>
        <Icon icon={ArrowLeft} size="sm" />
        Back
      </button>
      <section className="role-focus">
        {cover ? (
          <div className="role-focus-photo">
            <img src={cover.url} alt="" />
          </div>
        ) : null}
        <div className="role-focus-body">
          <h2>{role.organization || role.title || "Untitled"}</h2>
          {role.organization && role.title ? <p className="role-focus-title">{role.title}</p> : null}
          {place || period ? (
            <p className="role-focus-meta">
              {place ? <span>{place}</span> : null}
              {place && period ? <span aria-hidden="true">·</span> : null}
              {period ? <span>{period}</span> : null}
              {dates.isCurrent ? <span className="role-focus-current">current</span> : null}
              {tenure ? <span className="role-focus-tenure">({tenure})</span> : null}
            </p>
          ) : null}
          {showSiteNotes && sites.length === 1 ? <p className="preview-site-note">{sites[0]?.note}</p> : null}
          {showSiteNotes && sites.length > 1 ? (
            <ul className="preview-sites">
              {sites.map((site) => (
                <li key={site.id}>{[site.place, site.note].filter(Boolean).join(" · ")}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </section>
      <div className="role-reading">
        {story ? (
          <section>
            <h3>Story</h3>
            <p className="role-sheet-body">{story}</p>
          </section>
        ) : null}
        {evidence.achievements.length > 0 || alsoHere.length > 0 ? (
          <section>
            <h3>Achievements</h3>
            <ul className="role-reading-list">
              {evidence.achievements.map((item) => (
                <li key={item.statement}>
                  {item.statement}
                  {ownStory(item.statement) ? <PreviewStory story={ownStory(item.statement)!} roles={allRoles} role={role} focus={openStoryId} /> : null}
                  {item.evidence.length > 0 ? (
                    <ul className="role-evidence-list">
                      {item.evidence.map((source) => (
                        <PreviewEvidence key={source.id} item={source} />
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
              {alsoHere.map((item) => (
                <li key={`${item.fromRoleId ?? role.id}-${item.achievementId}`}>
                  {item.statement}
                  <PreviewStory story={item} roles={allRoles} role={role} focus={openStoryId} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {evidence.other.length > 0 ? (
          <section>
            <h3>Evidence</h3>
            <ul className="role-evidence-list">
              {evidence.other.map((source) => (
                <PreviewEvidence key={source.id} item={source} />
              ))}
            </ul>
          </section>
        ) : null}
        {tools.length > 0 ? <p className="work-map-preview-skills">Tools: {tools.join(" · ")}</p> : null}
        {chips.length > 0 ? (
          <ul className="work-map-preview-chips">
            {chips.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ) : null}
        {role.milestones.length > 0 ? (
          <section>
            <h3>Milestones</h3>
            <ul className="role-reading-list">
              {role.milestones.map((item) => (
                <li key={item.id}>{item.title}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {media.length > 0 ? (
          <section>
            <h3>Media</h3>
            <ul className="role-reading-list">
              {media.map((item) => (
                <li key={item.id}>
                  {item.kind === "photo" ? <img src={item.url} alt="" /> : null}
                  {item.title || item.caption || "Media"}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </section>
  );
}

/** The page's featured story, only when it is itself in the copy being previewed. */
function featuredStoryOf(snapshot: PreviewSnapshot | null): { role: PreviewRole; story: PublishedStory } | null {
  const named = snapshot?.featuredStory;
  if (!snapshot || !named) return null;
  const role = snapshot.roles.find((item) => item.id === named.roleId);
  const story = role?.stories?.find((item) => item.achievementId === named.achievementId && !item.fromRoleId);
  return role && story ? { role, story } : null;
}

const storyLead = (story: PublishedStory) => story.problem || story.action || story.result;

const STORY_SIDES = [
  { side: "problem", heading: "The problem was real" },
  { side: "response", heading: "My part" },
] as const;

/** One story under its achievement line: three parts, numbers, photos and outside sources by side. */
function PreviewStory({ story, roles, role, focus }: { story: PublishedStory; roles: PreviewRole[]; role: PreviewRole; focus: string | null }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const home = story.fromRoleId ? roles.find((item) => item.id === story.fromRoleId) : undefined;
  const mine = !story.fromRoleId;
  const wanted = mine && focus === story.achievementId;
  useEffect(() => {
    if (!wanted || !ref.current) return;
    ref.current.open = true;
    ref.current.scrollIntoView?.({ block: "center" });
  }, [wanted]);
  const parts = [
    ["The problem", story.problem],
    ["What I did", story.action],
    ["The result", story.result],
  ] as const;
  return (
    <details className="preview-story" id={mine ? `story-${role.id}-${story.achievementId}` : undefined} ref={ref}>
      <summary>Read the story</summary>
      <p className="preview-story-title">
        <strong>{story.title}</strong>
        {story.date ? <span>{story.date}</span> : null}
        {story.checked ? null : <span className="preview-story-unchecked">Not checked yet</span>}
        {home ? <span>from {[home.title, home.organization].filter(Boolean).join(" at ")}</span> : null}
      </p>
      {parts
        .filter(([, text]) => text)
        .map(([label, text]) => (
          <section key={label}>
            <h4>{label}</h4>
            <p>{text}</p>
          </section>
        ))}
      {story.numbers.length > 0 ? (
        <ul className="preview-story-numbers">
          {story.numbers.map((item) => (
            <li key={`${item.value}-${item.label}`}>
              <strong>{item.value}</strong> <span>{item.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {story.photos.map((photo) => (
        <figure key={`${photo.when}-${photo.url}`}>
          <img src={photo.url} alt={photo.caption} />
          <figcaption>
            {photo.when === "before" ? "Before" : "After"}
            {photo.caption ? ` · ${photo.caption}` : ""}
          </figcaption>
        </figure>
      ))}
      {STORY_SIDES.map(({ side, heading }) => {
        const items = story.sources.filter((item) => item.side === side);
        return items.length > 0 ? (
          <section key={side}>
            <h4>{heading}</h4>
            <ul className="role-evidence-list">
              {items.map((item) => (
                <li key={item.id}>
                  <strong>{item.title}</strong>
                  <span>{[item.outlet, item.publishedOn].filter(Boolean).join(" · ")}</span>
                  {item.quote ? <q>{item.quote}</q> : null}
                  <span>
                    Outside material:{" "}
                    <a href={item.url} target="_blank" rel="noopener noreferrer">
                      Read the original
                    </a>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
    </details>
  );
}

function PreviewEvidence({ item }: { item: PublishedLinkedEvidence }) {
  const meta = [item.outlet, item.publishedOn, item.credit === "names-me" ? "Credited by name" : "Covers work they contributed to"].filter(Boolean);
  return (
    <li>
      <a href={item.url} target="_blank" rel="noopener noreferrer">
        {item.title}
      </a>
      <span>{meta.join(" · ")}</span>
      {item.quote ? <q>{item.quote}</q> : null}
      {item.timestamp ? <span>at {item.timestamp}</span> : null}
      {item.contribution ? <p>{item.contribution}</p> : null}
    </li>
  );
}
