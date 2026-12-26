import { useEffect, useRef, useState } from "react";
import {
  formatHistoryPeriod,
  formatHistoryPlace,
  formatTenureMonths,
  tenureMonths,
} from "@core/career-history";
import { roleGlance, type GlanceKind } from "@core/role-glance";
import { roleLinkList } from "@core/role-links";
import { setupGroupsShown } from "@core/role-work-setup";
import { roleHasMapPlace } from "@core/home-workspace";
import type { MapSettings } from "@core/map-settings";
import { roleCoverPhoto, type WorkMapRole } from "@core/work-map";
import { ArrowLeft, Banknote, BriefcaseBusiness, CalendarDays, ChevronRight, Clock, ImagePlus, Images, Lock, MapPin, Pencil, Plus, Star, Trash2, UserRound, X, type LucideIcon } from "lucide-react";
import { AchievementDate } from "./AchievementDate";
import { AchievementDetail } from "./AchievementDetail";
import { AchievementProof } from "./AchievementProof";
import { RoleDocuments } from "./RoleDocuments";
import { RolePeople } from "./RolePeople";
import { RoleSettings, type RoleSettingsPanel } from "./RoleSettings";
import { RoleEvents } from "./RoleEvents";
import { RoleHistoryCard, type HistoryTarget } from "./RoleHistoryCard";
import { RoleReflectionSection } from "./RoleMoreSections";
import { RolePayPeriods } from "./RolePayPeriods";
import { RolePaySection } from "./RolePaySection";
import { RolePlaces } from "./RolePlaces";
import { RoleWorkSetup } from "./RoleWorkSetup";
import { BrandLogo } from "./BrandLogo";
import { CareerMap } from "./CareerMap";
import { SocialMark } from "./SocialMark";
import "./role-view.css";

// How many achievements the card lists before "See all".
const SHORT_ACHIEVEMENTS = 4;

type FoldPart = "setup" | "pay" | "periods";
const OPEN_PARTS_KEY = "docier:role-open-parts";
const FOLD_PARTS: FoldPart[] = ["setup", "pay", "periods"];

function readOpenParts(): FoldPart[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(OPEN_PARTS_KEY) ?? "[]") as unknown;
    return Array.isArray(saved) ? FOLD_PARTS.filter((part) => saved.includes(part)) : [];
  } catch {
    return [];
  }
}

function writeOpenParts(parts: FoldPart[]) {
  try {
    if (parts.length === 0) window.localStorage.removeItem(OPEN_PARTS_KEY);
    else window.localStorage.setItem(OPEN_PARTS_KEY, JSON.stringify(parts));
  } catch {
    // Storage can be unavailable; the cards then stay as left only while the page is open.
  }
}

type RoleTab = "overview" | "achievements" | "setup" | "pay" | "periods" | "colleagues" | "documents";

const GLANCE_ICON: Record<GlanceKind, LucideIcon> = {
  work: BriefcaseBusiness,
  hours: Clock,
  manager: UserRound,
  pay: Banknote,
};

/** A thing picked in the role's History, to show in the role. */
/** What to show on a role: an achievement, a person, the start, or a tab (`id` is the tab). */
export type RoleFocusRequest = { kind: "achievement" | "person" | "overview" | "tab" | "settings" | "history"; id: string; nonce: number };

/**
 * One role, opened from Career History: its photo as a banner (or a cream band),
 * its name below, a line of what it was like at a glance, and its parts as cards
 * in two columns: its story on the left, its map, people and papers on the right.
 * The role's History sits beside it.
 */
export function RoleView({
  role,
  roles,
  onSaved,
  focusRequest = null,
  onClose,
  mapSettings = null,
  refreshKey,
}: {
  role: WorkMapRole;
  roles: WorkMapRole[];
  onSaved: () => void;
  focusRequest?: RoleFocusRequest | null;
  /** Back to the Career History list; shown where the list is hidden to make room. */
  onClose?: () => void;
  /** The map's look, for the role's map card. */
  mapSettings?: MapSettings | null;
  /** Changes when Home is refreshed (the window comes back) or its schedule is saved. */
  refreshKey?: unknown;
}) {
  // Setup and Pay start folded to one line each; the card a request asked for gets the keyboard.
  // Which of Setup, Pay & benefits and Pay periods are open, kept as the occupant left them, for every job.
  const [unfolded, setUnfoldedState] = useState<FoldPart[]>(readOpenParts);
  const setUnfolded = (change: (list: FoldPart[]) => FoldPart[]) =>
    setUnfoldedState((list) => {
      const next = change(list);
      writeOpenParts(next);
      return next;
    });
  const [focusCard, setFocusCard] = useState<{ id: RoleTab; nonce: number } | null>(null);
  const [settings, setSettings] = useState<RoleSettingsPanel | null>(null);
  // Saves from the role's settings, its shifts among them, so History reads the shifts again.
  const [settingsSaves, setSettingsSaves] = useState(0);
  const galleryRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMessage, setPhotoMessage] = useState("");

  async function addPhotos(files: FileList | null) {
    if (!files || files.length === 0) return;
    setPhotoBusy(true);
    setPhotoMessage("");
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.set("photo", file);
        const response = await fetch(`/api/work-map/roles/${encodeURIComponent(role.id)}/photos`, { method: "POST", body: form });
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: string };
          setPhotoMessage(body.error ?? "That photo could not be added.");
          break;
        }
      }
      onSaved();
    } catch {
      setPhotoMessage("The photo could not be added. Check your connection and try again.");
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function removePhoto(id: string) {
    if (!window.confirm("Remove this photo from the role?")) return;
    setPhotoBusy(true);
    setPhotoMessage("");
    try {
      const response = await fetch(`/api/work-map/roles/${encodeURIComponent(role.id)}/media/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) setPhotoMessage("That photo could not be removed. Try again.");
      else onSaved();
    } catch {
      setPhotoMessage("That photo could not be removed. Check your connection and try again.");
    } finally {
      setPhotoBusy(false);
    }
  }

  // A different role starts with no settings or achievement open; the folding cards stay as the occupant left them.
  // This runs before the focus request below, so a request made with the role still lands.
  useEffect(() => {
    setSettings(null);
    setOpenAchievement(null);
    achievementsRef.current?.close();
  }, [role.id]);

  const [openAchievement, setOpenAchievement] = useState<string | null>(null);
  // The card keeps to a few short rows; the whole list and each achievement open in a window.
  const achievementsRef = useRef<HTMLDialogElement>(null);
  function openAchievementWindow(id: string | null) {
    setOpenAchievement(id);
    const dialog = achievementsRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }
  const [peopleRequest, setPeopleRequest] = useState<{ linkId: string; nonce: number } | null>(null);
  const [historyRequest, setHistoryRequest] = useState<{ id: string; nonce: number } | null>(null);
  // An entry in History asks to be shown in the job.
  function showFromHistory(target: HistoryTarget) {
    if (target.kind === "achievement") {
      openTab("achievements");
      openAchievementWindow(target.id);
    } else if (target.kind === "person") {
      openTab("colleagues");
      setPeopleRequest({ linkId: target.id, nonce: Date.now() });
    } else if (target.kind === "shifts") setSettings("shifts");
    else openTab("overview");
  }
  // Something picked in History: show it here. An achievement opens on its own;
  // a person opens the list of people worked with.
  useEffect(() => {
    if (!focusRequest) return;
    setSettings(null);
    if (focusRequest.kind === "overview") {
      openTab("overview");
      return;
    }
    if (focusRequest.kind === "tab") {
      openTab(focusRequest.id as RoleTab);
      return;
    }
    if (focusRequest.kind === "settings") {
      setSettings(focusRequest.id as RoleSettingsPanel);
      return;
    }
    if (focusRequest.kind === "history") {
      setHistoryRequest({ id: focusRequest.id, nonce: focusRequest.nonce });
      return;
    }
    if (focusRequest.kind === "person") {
      openTab("colleagues");
      setPeopleRequest({ linkId: focusRequest.id, nonce: focusRequest.nonce });
      return;
    }
    openTab("achievements");
    openAchievementWindow(focusRequest.id);
    // openTab is the same every render for what it does; only a new request should run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  // A part asked for (a glance item, a search hit, History): bring its card into view and to the keyboard.
  useEffect(() => {
    if (!focusCard) return;
    const card = document.getElementById(cardId(focusCard.id));
    if (!card) return;
    card.scrollIntoView?.({ block: "start", behavior: "smooth" });
    card.focus({ preventScroll: true });
    // cardId depends only on the role, which a new request already reflects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusCard]);

  const name = role.organization.trim() || role.title.trim() || "Untitled";
  const subtitle = role.organization.trim() ? role.title.trim() : "";
  const cover = roleCoverPhoto(role.media);
  const photos = role.media.filter((item) => item.kind === "photo");
  const place = formatHistoryPlace(role);
  const period = formatHistoryPeriod(role.startDate, role.endDate, role.isCurrent);
  const tenure = formatTenureMonths(tenureMonths(role.startDate, role.endDate, role.isCurrent));
  const details = role.details;
  const summary = details.summary.trim();
  const description = role.description.trim();
  const links = roleLinkList(details);
  const isJob = role.kind !== "school";
  const glance = isJob ? roleGlance(details) : [];
  // A school keeps Setup only for what it holds there (skills, equipment, or job-only data kept from before); Pay is for jobs.
  const holdsSetup =
    details.skills.length > 0 ||
    details.skillsGained.length > 0 ||
    details.techStack.length > 0 ||
    details.equipmentItems.length > 0 ||
    details.equipment.length > 0 ||
    setupGroupsShown(role.kind, details).length > 0;
  const foldParts: FoldPart[] = isJob ? ["setup", "pay", "periods"] : holdsSetup ? ["setup"] : [];
  // Each part is a card; a request for a part (once a tab) lands on its card.
  const cardId = (id: RoleTab) => `${role.id}-card-${id}`;

  function openTab(next: RoleTab) {
    if (next === "setup" || next === "pay" || next === "periods") setUnfolded((list) => (list.includes(next) ? list : [...list, next]));
    if (next !== "achievements") setOpenAchievement(null);
    setFocusCard({ id: next, nonce: Math.random() });
  }

  return (
    <article className="role-view" aria-label={name}>
      {onClose ? (
        <button type="button" className="role-view-back" onClick={onClose}>
          <ArrowLeft size={15} aria-hidden="true" />
          Career history
        </button>
      ) : null}

      {settings ? (
        <RoleSettings
          role={role}
          panel={settings}
          onClose={() => setSettings(null)}
          onSaved={() => {
            setSettingsSaves((count) => count + 1);
            onSaved();
          }}
        />
      ) : null}

      {/* The role's parts as cards, all in view at once: its banner and story on the left, and beside them from the top its map and people. */}
      <div className="role-ws">
        <div className="role-ws-main">
          <div className="role-ws-card role-ws-head">
            <header className={cover ? "role-view-banner" : "role-view-banner is-cream"}>
              {cover ? <img className="role-view-cover" src={cover.url} alt="" /> : null}
              <div className="role-view-heading">
                <div className="role-view-actions">
                  {photos.length > 0 ? (
                    <button type="button" className="role-view-glass" onClick={() => galleryRef.current?.showModal()}>
                      <Images size={15} aria-hidden="true" />
                      {photos.length === 1 ? "1 photo" : `${photos.length} photos`}
                    </button>
                  ) : (
                    <button type="button" className="role-view-glass" disabled={photoBusy} onClick={() => fileRef.current?.click()}>
                      <ImagePlus size={15} aria-hidden="true" />
                      {photoBusy ? "Adding…" : "Add photos"}
                    </button>
                  )}
                  <button type="button" className="role-view-glass" onClick={() => setSettings("basics")}>
                    <Pencil size={14} aria-hidden="true" />
                    Edit
                  </button>
                </div>
              </div>
            </header>
      
            <div className="role-view-names">
              <div className="role-view-name-row">
                <h1>{name}</h1>
                {isJob && details.workplaceRating ? (
                  <button
                    type="button"
                    className="role-view-rating"
                    title="Your overall rating, in Looking back"
                    aria-label={`Rated ${details.workplaceRating} out of 5 overall`}
                    onClick={() => openTab("overview")}
                  >
                    <Star size={15} aria-hidden="true" />
                    {details.workplaceRating}/5
                  </button>
                ) : null}
                {links.length > 0 ? (
                  <nav className="role-view-links" aria-label="Company links">
                    {links.map((link) =>
                      link.kind === "website" ? (
                        // The website by a globe alone, like the networks; its address shows on hover and is read aloud.
                        <a key={link.kind} className="is-logo is-site" href={link.url} target="_blank" rel="noreferrer" title={link.label} aria-label={`Website: ${link.label}`}>
                          <SocialMark kind="site" />
                        </a>
                      ) : (
                        // A network's logo says what it is; its name shows on hover and is read aloud.
                        <a key={link.kind} className="is-logo" href={link.url} target="_blank" rel="noreferrer" title={link.label} aria-label={link.label}>
                          <BrandLogo kind={link.kind} />
                        </a>
                      ),
                    )}
                  </nav>
                ) : null}
              </div>
              <div className="role-view-title-row">
                {subtitle ? <p>{subtitle}</p> : null}
                {subtitle && (place || period) ? <span className="role-view-divider" aria-hidden="true" /> : null}
                <p className="role-view-span">
                  {[place, period].filter(Boolean).join(" · ")}
                  {tenure ? <span className="role-view-tenure">({tenure})</span> : null}
                </p>
              </div>
            </div>
      
            {glance.length > 0 ? (
              <ul className="role-view-glance" aria-label={`${name} at a glance`}>
                {glance.map((item) => {
                  const Icon = GLANCE_ICON[item.kind];
                  return (
                    <li key={item.kind}>
                      <button type="button" onClick={() => openTab(item.tab)}>
                        <Icon size={15} aria-hidden="true" />
                        <span>{item.text}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>

          <section className="role-ws-card" id={cardId("achievements")} tabIndex={-1} aria-labelledby={`${role.id}-achievements`}>
            <div className="role-view-section-head">
              <h2 id={`${role.id}-achievements`}>Achievements</h2>
              {role.achievements.length > 0 ? <span className="role-ws-count">{role.achievements.length}</span> : null}
            </div>
            {role.achievements.length > 0 ? (
              <ol className="achievement-rows is-short">
                {role.achievements.slice(0, SHORT_ACHIEVEMENTS).map((achievement, index) => {
                  const id = role.achievementIds?.[index];
                  const label = role.achievementTitles?.[index] || achievement;
                  return (
                    <li key={id ?? index} className="achievement-row is-short" data-achievement-id={id}>
                      {id ? (
                        <button type="button" className="achievement-row-open" title={achievement} onClick={() => openAchievementWindow(id)}>
                          <span className="achievement-row-text">{label}</span>
                          <ChevronRight size={15} aria-hidden="true" className="achievement-row-chevron" />
                        </button>
                      ) : (
                        <span className="achievement-row-text" title={achievement}>{label}</span>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <button type="button" className="role-group-add" onClick={() => setSettings("achievements")}>
                + Add an achievement: what are you proud of from {name}?
              </button>
            )}
            {role.achievements.length === 0 ? null : (
              <div className="role-ws-card-foot">
                <button type="button" className="role-view-text role-inline-add" onClick={() => setSettings("achievements")}>
                  <Plus size={14} aria-hidden="true" /> Add an achievement
                </button>
                {role.achievements.length > SHORT_ACHIEVEMENTS ? (
                  <button type="button" className="role-view-text" onClick={() => openAchievementWindow(null)}>
                    See all {role.achievements.length} achievements
                  </button>
                ) : null}
              </div>
            )}
          </section>

          <div className="role-ws-pair">
            <section className="role-ws-card role-view-about" id={cardId("overview")} tabIndex={-1} aria-labelledby={`${role.id}-about`}>
              <div className="role-view-section-head">
                <h2 id={`${role.id}-about`}>Description</h2>
                {summary || description ? (
                  <button type="button" className="role-edit" onClick={() => setSettings("about")}>
                    Edit
                  </button>
                ) : null}
              </div>
              {summary || description ? (
                <div className="role-view-story">
                  {summary ? <p className="role-view-lead">{summary}</p> : null}
                  {description && description !== summary ? <p>{description}</p> : null}
                </div>
              ) : (
                <button type="button" className="role-group-add" onClick={() => setSettings("about")}>
                  + Add a few lines about what this {role.kind === "school" ? "was" : "job was"}
                </button>
              )}
              {isJob ? <RoleReflectionSection role={role} onEdit={setSettings} /> : null}
            </section>

            <section className="role-ws-card role-view-photos" aria-labelledby={`${role.id}-photos`}>
              <div className="role-view-section-head">
                <h2 id={`${role.id}-photos`}>Photos &amp; events</h2>
                {photos.length > 0 ? (
                  <button type="button" className="role-view-text" onClick={() => galleryRef.current?.showModal()}>
                    See all
                  </button>
                ) : null}
              </div>
              {photos.length > 0 ? (
                <>
                  <div className="role-view-strip">
                    {photos.slice(0, 6).map((photo) => (
                      <button key={photo.id} type="button" onClick={() => galleryRef.current?.showModal()} aria-label={photo.caption || photo.title || "Photo"}>
                        <img src={photo.url} alt="" />
                      </button>
                    ))}
                  </div>
                  <button type="button" className="role-view-text role-inline-add" disabled={photoBusy} onClick={() => fileRef.current?.click()}>
                    <Plus size={14} aria-hidden="true" /> {photoBusy ? "Adding…" : "Add photos"}
                  </button>
                </>
              ) : (
                <button type="button" className="role-group-add" disabled={photoBusy} onClick={() => fileRef.current?.click()}>
                  {photoBusy ? "Adding…" : `+ Add photos from ${name}`}
                </button>
              )}
              {photoMessage ? <p className="role-view-error" role="alert">{photoMessage}</p> : null}
              <RoleEvents role={role} onSaved={onSaved} />
            </section>
          </div>
        </div>

        <aside className="role-ws-side" aria-label={`More about ${name}`}>
          <section className="role-ws-card role-ws-map" aria-labelledby={`${role.id}-map`}>
            <div className="role-view-section-head">
              <h2 id={`${role.id}-map`}>Map</h2>
            </div>
            <div className="role-ws-map-frame">
              <CareerMap
                emptyNote={roleHasMapPlace(role) ? null : { title: "No place yet.", detail: "Add a workplace under Places." }}
                fitKey={`role-view:${role.id}:${roleHasMapPlace(role) ? "placed" : "unplaced"}`}
                fitMode={roleHasMapPlace(role) ? "pin" : "hold"}
                onSelect={() => {}}
                roles={[role]}
                selectedId={role.id}
                settings={mapSettings}
                viewKey="role-view"
              />
            </div>
          </section>

          <RoleHistoryCard
            role={role}
            onSaved={onSaved}
            onSelect={showFromHistory}
            openRequest={historyRequest}
            refreshKey={`${String(refreshKey ?? "")}:${settingsSaves}`}
          />

          <section className="role-ws-card" id={cardId("colleagues")} tabIndex={-1} aria-labelledby={`${role.id}-colleagues`}>
            <div className="role-view-section-head">
              <h2 id={`${role.id}-colleagues`}>Colleagues</h2>
              {role.people?.length ? <span className="role-ws-count">{role.people.length}</span> : null}
            </div>
            <RolePeople role={role} roles={roles} onSaved={onSaved} openRequest={peopleRequest} />
          </section>

          <section className="role-ws-card" id={cardId("documents")} tabIndex={-1} aria-labelledby={`${role.id}-documents`}>
            <div className="role-view-section-head">
              <h2 id={`${role.id}-documents`}>Documents</h2>
              {role.documents?.length ? <span className="role-ws-count">{role.documents.length}</span> : null}
            </div>
            <RoleDocuments role={role} onSaved={onSaved} />
          </section>

          <section className="role-ws-card role-view-places" aria-labelledby={`${role.id}-places`}>
            <div className="role-view-section-head">
              <h2 id={`${role.id}-places`}>Places</h2>
            </div>
            <RolePlaces role={role} mainPlace={place} onSaved={onSaved} />
          </section>

          {foldParts.map((part) => (
            <section key={part} className="role-ws-card role-ws-fold" id={cardId(part)} tabIndex={-1} aria-labelledby={`${role.id}-${part}`}>
              <div className="role-view-section-head">
                <h2 id={`${role.id}-${part}`}>{part === "setup" ? "Setup" : part === "pay" ? "Pay & benefits" : "Pay periods"}</h2>
                {part !== "setup" ? <Lock size={12} aria-label="Only you see this" className="role-view-tab-lock" /> : null}
                <button
                  type="button"
                  className="role-view-text role-ws-fold-toggle"
                  aria-expanded={unfolded.includes(part)}
                  aria-controls={`${cardId(part)}-body`}
                  onClick={() => setUnfolded((list) => (list.includes(part) ? list.filter((item) => item !== part) : [...list, part]))}
                >
                  {unfolded.includes(part) ? "Close" : "Open"}
                </button>
              </div>
              {unfolded.includes(part) ? (
                <div className="role-ws-fold-body" id={`${cardId(part)}-body`}>
                  {part === "setup" ? (
                    <RoleWorkSetup role={role} onEdit={setSettings} />
                  ) : part === "pay" ? (
                    <RolePaySection role={role} onEdit={setSettings} onSaved={onSaved} />
                  ) : (
                    <RolePayPeriods role={role} onEdit={setSettings} />
                  )}
                </div>
              ) : null}
            </section>
          ))}
        </aside>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        multiple
        hidden
        onChange={(event) => void addPhotos(event.target.files)}
      />
      <dialog
        ref={achievementsRef}
        className="role-achievements-window"
        aria-label={`${name} achievements`}
        onClose={() => setOpenAchievement(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="role-view-gallery-head">
          <b>{name} · Achievements</b>
          <button type="button" className="role-view-round" aria-label="Close" onClick={() => achievementsRef.current?.close()}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="role-achievements-window-body">
          {openAchievement ? (
            <AchievementDetail role={role} achievementId={openAchievement} onBack={() => setOpenAchievement(null)} onSaved={onSaved} />
          ) : (
            <>
            <ol className="achievement-rows">
              {role.achievements.map((achievement, index) => {
                const id = role.achievementIds?.[index];
                const links = role.achievementLinks?.[index];
                const counts = [
                  { icon: UserRound, n: links?.people.length ?? 0, label: "people" },
                  { icon: CalendarDays, n: links?.moments.length ?? 0, label: "events and milestones" },
                  { icon: MapPin, n: links?.places.length ?? 0, label: "places" },
                ].filter((item) => item.n > 0);
                return (
                  <li key={id ?? index} className="achievement-row" data-achievement-id={id}>
                    {id ? (
                      <button type="button" className="achievement-row-open" onClick={() => openAchievementWindow(id)}>
                        {role.achievementTitles?.[index] ? (
                          <span className="achievement-row-titled">
                            <b>{role.achievementTitles[index]}</b>
                            <span className="achievement-row-text is-description" title={achievement}>
                              {achievement}
                            </span>
                          </span>
                        ) : (
                          <span className="achievement-row-text" title={achievement}>
                            {achievement}
                          </span>
                        )}
                        <ChevronRight size={16} aria-hidden="true" className="achievement-row-chevron" />
                      </button>
                    ) : (
                      <span className="achievement-row-text">{achievement}</span>
                    )}
                    {id ? (
                      <div className="achievement-row-meta">
                        <AchievementDate role={role} achievementId={id} date={role.achievementDates?.[index] ?? ""} onSaved={onSaved} />
                        <AchievementProof role={role} achievementId={id} statement={achievement} onSaved={onSaved} />
                        {counts.map(({ icon: CountIcon, n, label }) => (
                          <span key={label} className="achievement-row-count" title={`Linked to ${n} ${label}`}>
                            <CountIcon size={12} aria-hidden="true" /> {n}
                          </span>
                        ))}
                        {(links?.skills ?? []).slice(0, 3).map((skill) => (
                          <span key={skill} className="achievement-row-skill">
                            {skill}
                          </span>
                        ))}
                        {(links?.skills.length ?? 0) > 3 ? (
                          <span className="achievement-row-count">+{(links?.skills.length ?? 0) - 3}</span>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
              <button
                type="button"
                className="role-view-text role-inline-add"
                onClick={() => {
                  achievementsRef.current?.close();
                  setSettings("achievements");
                }}
              >
                <Plus size={14} aria-hidden="true" /> Add an achievement
              </button>
            </>
          )}
        </div>
      </dialog>
      <dialog
        ref={galleryRef}
        className="role-view-gallery"
        aria-label={`${name} photos`}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="role-view-gallery-head">
          <b>{name} · Photos</b>
          <button type="button" className="role-view-round" aria-label="Close" onClick={() => galleryRef.current?.close()}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="role-view-gallery-grid">
          {photos.map((photo) => (
            <figure key={photo.id}>
              <img src={photo.url} alt={photo.caption || photo.title || ""} />
              <figcaption>
                <span>{photo.caption}</span>
                <button type="button" className="role-view-text" disabled={photoBusy} onClick={() => void removePhoto(photo.id)}>
                  <Trash2 size={13} aria-hidden="true" /> Remove
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
      </dialog>
    </article>
  );
}

