import { useEffect, useRef, useState } from "react";
import {
  STORY_LIMITS,
  storySourceGroups,
  storyState,
  type AchievementStory,
  type StoryDraft,
  type StoryNumber,
  type StoryPhoto,
  type StorySide,
  type StoryState,
} from "@core/impact-story";
import { storyHashFor, type WorkMapRole } from "@core/work-map";
import { ExternalLink, Plus, Sparkles, X } from "lucide-react";
import { AchievementProof } from "./AchievementProof";
import "./story-editor.css";

/** What the Story control says for each state of a story. */
export const STORY_BADGE: Record<StoryState, string> = {
  none: "Write the story",
  draft: "Story · draft",
  unchecked: "Story · not checked yet",
  ready: "Story · ready",
  "left-off": "Story · left off",
};

/** The story on one achievement of a role, or null. */
export function roleStory(role: WorkMapRole, achievementId: string): AchievementStory | null {
  const index = role.achievementIds?.indexOf(achievementId) ?? -1;
  return index >= 0 ? role.achievementStories?.[index] ?? null : null;
}

/** Where the story on one achievement stands, against the role as it is now. */
export function roleStoryState(role: WorkMapRole, achievementId: string): StoryState {
  return storyState(roleStory(role, achievementId), storyHashFor(role, achievementId));
}

const storyPath = (roleId: string, achievementId: string) =>
  `/api/work-map/roles/${encodeURIComponent(roleId)}/achievements/${encodeURIComponent(achievementId)}/story`;

/** Takes the story off an achievement after asking; the achievement and its sources stay. Returns whether it went. */
export async function removeStory(roleId: string, achievementId: string): Promise<boolean | "failed"> {
  if (!window.confirm("Remove this story? The achievement and its sources stay.")) return false;
  try {
    const response = await fetch(storyPath(roleId, achievementId), { method: "DELETE" });
    return response.ok ? true : "failed";
  } catch {
    return "failed";
  }
}

/** Asks before story text that hasn't been saved is closed away; true when it may go. */
export function confirmDiscardStory(): boolean {
  return window.confirm("Close without saving the story?");
}

type Form = {
  problem: string;
  action: string;
  result: string;
  numbers: StoryNumber[];
  photos: StoryPhoto[];
  alsoOn: string[];
  featured: boolean;
};

type Part = "problem" | "action" | "result";

const PARTS: Array<{ key: Part; label: string; suggested: string; hint: string }> = [
  { key: "problem", label: "The problem", suggested: "Suggested problem", hint: "What was wrong, and why it mattered." },
  { key: "action", label: "What I did", suggested: "Suggested what I did", hint: "Your part, in your own words." },
  { key: "result", label: "The result", suggested: "Suggested result", hint: "What changed because of it." },
];

const GROUPS: Array<{ side: StorySide; label: string }> = [
  { side: "problem", label: "The problem was real" },
  { side: "response", label: "My part" },
];

const CHECKS = [
  "Nothing here is under an NDA or confidential to an employer.",
  "No one can be identified without their consent, children especially.",
  "The sources are public.",
];

const SAVE_ERROR: Record<string, string> = {
  "story-too-long": "Part of the story is too long. Shorten it and save again.",
  "story-invalid": "The story could not be saved. Check each part and try again.",
};

function formFrom(story: AchievementStory | null): Form {
  return {
    problem: story?.problem ?? "",
    action: story?.action ?? "",
    result: story?.result ?? "",
    numbers: story?.numbers.map((number) => ({ ...number })) ?? [],
    photos: story?.photos.map((photo) => ({ ...photo })) ?? [],
    alsoOn: story?.alsoOn ?? [],
    featured: story?.featured ?? false,
  };
}

/** The form as the server will store it, to tell whether anything is left to save. */
function cleaned(form: Form) {
  return JSON.stringify({
    problem: form.problem.trim(),
    action: form.action.trim(),
    result: form.result.trim(),
    numbers: form.numbers.filter((number) => number.value.trim()).map((number) => ({ value: number.value.trim(), label: number.label.trim() })),
    photos: form.photos.map((photo) => ({ ...photo, caption: photo.caption.trim() })),
    alsoOn: [...form.alsoOn].sort(),
    featured: form.featured,
  });
}

/**
 * One achievement told as a story: the problem, what I did and the result,
 * with numbers, photos and sources. The same editor writes a story and
 * changes it; the assistant's draft is only a suggestion until it is kept and
 * saved, and a story is checked here or at publish before it goes on the page.
 */
export function StoryEditor({
  role,
  roles,
  achievementId,
  onSaved,
  onClose,
  onDirtyChange,
}: {
  role: WorkMapRole;
  roles: WorkMapRole[];
  achievementId: string;
  onSaved: () => void;
  onClose: () => void;
  /** Told whether there is anything unsaved, so whatever can close the editor from outside asks first. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const story = roleStory(role, achievementId);
  const state = roleStoryState(role, achievementId);
  const [form, setForm] = useState<Form>(() => formFrom(story));
  const [moved, setMoved] = useState<Record<string, StorySide>>({});
  const [suggestion, setSuggestion] = useState<StoryDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [message, setMessage] = useState("");
  const [note, setNote] = useState("");
  const [askRemote, setAskRemote] = useState(false);
  const [allowRemote, setAllowRemote] = useState(false);
  const [checkHash, setCheckHash] = useState<string | null>(null);
  const [linkRequest, setLinkRequest] = useState(0);

  const base = `/api/work-map/roles/${encodeURIComponent(role.id)}`;
  const evidence = role.linkedEvidence;
  const groups = storySourceGroups(evidence, achievementId, moved);
  const storedSide = storySourceGroups(evidence, achievementId);
  const sidesToSave = Object.entries(moved).filter(([id, side]) => !storedSide[side].some((item) => item.id === id));
  const dirty = cleaned(form) !== cleaned(formFrom(story)) || sidesToSave.length > 0;
  const reportDirty = useRef(onDirtyChange);
  reportDirty.current = onDirtyChange;
  useEffect(() => reportDirty.current?.(dirty), [dirty]);
  // Once closed there is nothing left unsaved.
  useEffect(() => () => reportDirty.current?.(false), []);
  const photos = role.media.filter((item) => item.kind === "photo");
  const otherRoles = roles.filter((item) => item.id !== role.id);
  const index = role.achievementIds?.indexOf(achievementId) ?? -1;
  const title = (index >= 0 ? role.achievementTitles?.[index] : "") || (index >= 0 ? role.achievements[index] : "") || "";
  const month = index >= 0 ? role.achievementDates?.[index] ?? "" : "";

  const setPart = (part: Part, value: string) => setForm((current) => ({ ...current, [part]: value }));
  const setNumber = (at: number, change: Partial<StoryNumber>) =>
    setForm((current) => ({ ...current, numbers: current.numbers.map((number, i) => (i === at ? { ...number, ...change } : number)) }));
  const setPhoto = (mediaId: string, change: Partial<StoryPhoto>) =>
    setForm((current) => ({ ...current, photos: current.photos.map((photo) => (photo.mediaId === mediaId ? { ...photo, ...change } : photo)) }));

  async function save() {
    setBusy(true);
    setSaving(true);
    setMessage("");
    setNote("");
    try {
      const response = await fetch(storyPath(role.id, achievementId), {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...form,
          numbers: form.numbers.filter((number) => number.value.trim()),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setMessage(SAVE_ERROR[body.error ?? ""] ?? "The story could not be saved. Try again.");
        return;
      }
      // The server may have tidied it (a removed job, another story featured since), so the form takes what was kept.
      const saved = (await response.json().catch(() => ({}))) as { story?: AchievementStory };
      if (saved.story) setForm(formFrom(saved.story));
      // Sides live on the sources themselves, so they follow the story's own save.
      for (const [id, side] of sidesToSave) {
        const moving = await fetch(`${base}/linked-evidence/${encodeURIComponent(id)}/side`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ side }),
        });
        if (!moving.ok) {
          setMessage("The story was saved, but a source couldn't be moved. Try again.");
          onSaved();
          return;
        }
      }
      setMoved({});
      setNote("Saved.");
      onSaved();
    } catch {
      setMessage("The story could not be saved. Check your connection and try again.");
    } finally {
      setBusy(false);
      setSaving(false);
    }
  }

  async function remove() {
    setMessage("");
    const gone = await removeStory(role.id, achievementId);
    if (gone === "failed") setMessage("The story could not be removed. Try again.");
    if (gone !== true) return;
    onSaved();
    onClose();
  }

  async function makePublic(mediaId: string) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`${base}/media/${encodeURIComponent(mediaId)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isPublic: true }),
      });
      if (!response.ok) setMessage("That photo could not be made public. Try again.");
      else onSaved();
    } catch {
      setMessage("That photo could not be made public. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function makeSourcePublic(item: WorkMapRole["linkedEvidence"][number]) {
    setBusy(true);
    setMessage("");
    try {
      // The same change the evidence form makes; the server keeps the pin's side and the saved copy.
      const response = await fetch(`${base}/linked-evidence/${encodeURIComponent(item.id)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url: item.url,
          title: item.title,
          outlet: item.outlet,
          publishedOn: item.publishedOn,
          kind: item.kind,
          credit: item.credit,
          contribution: item.contribution,
          quote: item.quote,
          timestamp: item.timestamp,
          pin: { kind: "achievement", id: achievementId },
          isPublic: true,
        }),
      });
      if (!response.ok) setMessage("That source could not be made public. Try again.");
      else onSaved();
    } catch {
      setMessage("That source could not be made public. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function draft() {
    setDrafting(true);
    setMessage("");
    setNote("");
    try {
      const response = await fetch("/api/agency/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          purpose: "draft-story",
          scope: { type: "achievement", roleId: role.id, achievementId },
          grant: { remoteModel: allowRemote },
        }),
      });
      const refused = response.status === 403 ? ((await response.json().catch(() => ({}))) as { error?: string }) : null;
      if (refused?.error === "remote-model-grant-required") {
        // A cloud model needs the owner's say before career text leaves the computer.
        setAskRemote(true);
        setAllowRemote(false);
        setMessage("This uses a cloud model. Tick the box and ask again if this story's material may leave this computer.");
        return;
      }
      if (refused) {
        setMessage("Couldn't draft this. Try again or write it yourself.");
        return;
      }
      if (response.status === 409) {
        setMessage("Docier is already using the model.");
        return;
      }
      if (!response.ok) {
        setMessage("Connect a model in Settings before asking Docier.");
        return;
      }
      const body = (await response.json()) as { run?: { storyDraft?: StoryDraft | null } };
      const next = body.run?.storyDraft;
      if (!next) {
        setMessage("Couldn't draft this. Try again or write it yourself.");
        return;
      }
      setSuggestion(next);
    } catch {
      setMessage("Couldn't draft this. Check your connection and try again.");
    } finally {
      setDrafting(false);
    }
  }

  function keepPart(part: Part) {
    if (!suggestion) return;
    setPart(part, suggestion[part].slice(0, STORY_LIMITS.part));
    setSuggestion({ ...suggestion, [part]: "" });
  }

  function keepNumbers() {
    if (!suggestion) return;
    setForm((current) => {
      const seen = new Set(current.numbers.map((number) => `${number.value.trim()}|${number.label.trim()}`));
      const added = suggestion.numbers.filter((number) => !seen.has(`${number.value}|${number.label}`));
      return { ...current, numbers: [...current.numbers, ...added].slice(0, STORY_LIMITS.numbers) };
    });
    setSuggestion({ ...suggestion, numbers: [] });
  }

  function dropSide(evidenceId: string) {
    if (suggestion) setSuggestion({ ...suggestion, sides: suggestion.sides.filter((item) => item.evidenceId !== evidenceId) });
  }

  async function openCheck() {
    setBusy(true);
    setMessage("");
    setNote("");
    try {
      const response = await fetch("/api/work-map/stories/to-check");
      const body = (await response.json().catch(() => ({}))) as { stories?: Array<{ roleId: string; achievementId: string; hash: string }> };
      const entry = body.stories?.find((item) => item.roleId === role.id && item.achievementId === achievementId);
      if (entry) setCheckHash(entry.hash);
      else setNote("Nothing to check: your page isn't showing stories right now, so this one isn't asked about.");
    } catch {
      setMessage("The check could not be opened. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: "confirmed" | "left-off") {
    if (!checkHash) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`${storyPath(role.id, achievementId)}/check`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hash: checkHash, decision }),
      });
      if (response.status === 409) {
        setCheckHash(null);
        setMessage("This story changed since the check opened. Check it again.");
        onSaved();
        return;
      }
      if (!response.ok) {
        setMessage("Your answer could not be saved. Try again.");
        return;
      }
      setCheckHash(null);
      onSaved();
    } catch {
      setMessage("Your answer could not be saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function turnBackOn() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`${storyPath(role.id, achievementId)}/check`, { method: "DELETE" });
      if (!response.ok) setMessage("The story could not be turned back on. Try again.");
      else onSaved();
    } catch {
      setMessage("The story could not be turned back on. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  function close() {
    if (dirty && !confirmDiscardStory()) return;
    onClose();
  }

  const sourceTitle = (id: string) => evidence.find((item) => item.id === id)?.title ?? "A source";
  const sideSuggestions = (suggestion?.sides ?? []).filter((item) => evidence.some((source) => source.id === item.evidenceId));

  return (
    <div className="story-editor" aria-label="Story editor" role="region">
      <header className="story-editor-head">
        <p>
          <b>{title}</b>
          {month ? <span> · {month}</span> : null}
        </p>
        <button type="button" className="role-view-text" onClick={close} aria-label="Close the story">
          <X size={13} aria-hidden="true" /> Close
        </button>
      </header>

      {PARTS.map((part) => (
        <div key={part.key} className="story-editor-part">
          <label className="story-editor-label">
            {part.label}
            <small>{part.hint}</small>
            <textarea
              value={form[part.key]}
              onChange={(event) => setPart(part.key, event.target.value)}
              maxLength={STORY_LIMITS.part}
              rows={3}
              disabled={busy}
              aria-label={part.label}
            />
          </label>
          {suggestion?.[part.key] ? (
            <div className="story-editor-suggestion" role="group" aria-label={part.suggested}>
              <span className="story-editor-suggestion-tag">
                <Sparkles size={12} aria-hidden="true" /> Suggestion
              </span>
              <p>{suggestion[part.key]}</p>
              <span className="story-editor-row">
                <button type="button" className="role-view-ghost" onClick={() => keepPart(part.key)}>
                  Keep
                </button>
                <button type="button" className="role-view-text" onClick={() => setSuggestion({ ...suggestion, [part.key]: "" })}>
                  Discard
                </button>
              </span>
            </div>
          ) : null}
        </div>
      ))}

      <fieldset className="story-editor-group" disabled={busy}>
        <legend>Numbers</legend>
        {form.numbers.map((number, at) => (
          <span key={at} className="story-editor-number">
            <input
              value={number.value}
              onChange={(event) => setNumber(at, { value: event.target.value })}
              maxLength={STORY_LIMITS.numberValue}
              placeholder="40%"
              aria-label={`Number ${at + 1}`}
            />
            <input
              value={number.label}
              onChange={(event) => setNumber(at, { label: event.target.value })}
              maxLength={STORY_LIMITS.numberLabel}
              placeholder="fewer returns"
              aria-label={`What number ${at + 1} counts`}
            />
            <button
              type="button"
              className="role-view-text"
              aria-label={`Remove number ${at + 1}`}
              onClick={() => setForm((current) => ({ ...current, numbers: current.numbers.filter((_, i) => i !== at) }))}
            >
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        ))}
        {form.numbers.length < STORY_LIMITS.numbers ? (
          <button
            type="button"
            className="role-view-text story-editor-add"
            onClick={() => setForm((current) => ({ ...current, numbers: [...current.numbers, { value: "", label: "" }] }))}
          >
            <Plus size={12} aria-hidden="true" /> Add a number
          </button>
        ) : null}
        {suggestion && suggestion.numbers.length > 0 ? (
          <div className="story-editor-suggestion" role="group" aria-label="Suggested numbers">
            <span className="story-editor-suggestion-tag">
              <Sparkles size={12} aria-hidden="true" /> Suggestion
            </span>
            <ul>
              {suggestion.numbers.map((number, at) => (
                <li key={at}>
                  <b>{number.value}</b> {number.label}
                </li>
              ))}
            </ul>
            <span className="story-editor-row">
              <button type="button" className="role-view-ghost" onClick={keepNumbers}>
                Keep
              </button>
              <button type="button" className="role-view-text" onClick={() => setSuggestion({ ...suggestion, numbers: [] })}>
                Discard
              </button>
            </span>
          </div>
        ) : null}
      </fieldset>

      <fieldset className="story-editor-group" disabled={busy}>
        <legend>Photos</legend>
        {photos.length === 0 ? <p className="role-view-empty">Add photos to this job first, under Photos.</p> : null}
        {photos.map((media, at) => {
          const picked = form.photos.find((photo) => photo.mediaId === media.id);
          const name = media.title || `photo ${at + 1}`;
          return (
            <div key={media.id} className={picked ? "story-editor-photo is-picked" : "story-editor-photo"}>
              <img src={media.url} alt="" />
              <div className="story-editor-photo-fields">
                <label className="story-editor-check">
                  <input
                    type="checkbox"
                    checked={Boolean(picked)}
                    disabled={!picked && form.photos.length >= STORY_LIMITS.photos}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        photos: event.target.checked
                          ? [...current.photos, { mediaId: media.id, when: "before", caption: "" }]
                          : current.photos.filter((photo) => photo.mediaId !== media.id),
                      }))
                    }
                  />
                  Use photo {name}
                </label>
                {picked ? (
                  <>
                    <span className="story-editor-row">
                      <select
                        value={picked.when}
                        aria-label="Before or after"
                        onChange={(event) => setPhoto(media.id, { when: event.target.value as StoryPhoto["when"] })}
                      >
                        <option value="before">Before</option>
                        <option value="after">After</option>
                      </select>
                      <input
                        value={picked.caption}
                        onChange={(event) => setPhoto(media.id, { caption: event.target.value })}
                        maxLength={STORY_LIMITS.caption}
                        placeholder="What it shows"
                        aria-label="Caption"
                      />
                    </span>
                    {media.isPublic ? null : (
                      <span className="story-editor-private">
                        Private: won't show on your page
                        <button type="button" className="role-view-ghost" onClick={() => void makePublic(media.id)}>
                          Make public
                        </button>
                      </span>
                    )}
                  </>
                ) : null}
              </div>
            </div>
          );
        })}
      </fieldset>

      <fieldset className="story-editor-group" disabled={busy}>
        <legend>Sources</legend>
        {groups.problem.length + groups.response.length === 0 ? <p className="role-view-empty">No outside sources yet</p> : null}
        {GROUPS.map((group) => {
          const items = groups[group.side];
          if (items.length === 0) return null;
          const other = GROUPS.find((item) => item.side !== group.side)!;
          return (
            <div key={group.side} className="story-editor-sources" role="group" aria-label={group.label}>
              <h4>{group.label}</h4>
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <a href={item.url} target="_blank" rel="noreferrer">
                      {item.title}
                      <ExternalLink size={11} aria-hidden="true" />
                    </a>
                    <small>{[item.outlet, item.publishedOn].filter(Boolean).join(" · ")}</small>
                    {item.isPublic ? null : (
                      <span className="story-editor-private">
                        Private: won't show on your page
                        <button type="button" className="role-view-ghost" onClick={() => void makeSourcePublic(item)}>
                          Make public
                        </button>
                      </span>
                    )}
                    <button
                      type="button"
                      className="role-view-text"
                      onClick={() => setMoved((current) => ({ ...current, [item.id]: other.side }))}
                    >
                      Move to {other.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {sideSuggestions.length > 0 ? (
          <div className="story-editor-suggestion" role="group" aria-label="Suggested sides">
            <span className="story-editor-suggestion-tag">
              <Sparkles size={12} aria-hidden="true" /> Suggestion
            </span>
            <ul>
              {sideSuggestions.map((item) => (
                <li key={item.evidenceId}>
                  <span>
                    {sourceTitle(item.evidenceId)}: {GROUPS.find((group) => group.side === item.side)!.label}
                  </span>
                  <span className="story-editor-row">
                    <button
                      type="button"
                      className="role-view-ghost"
                      onClick={() => {
                        setMoved((current) => ({ ...current, [item.evidenceId]: item.side }));
                        dropSide(item.evidenceId);
                      }}
                    >
                      Keep
                    </button>
                    <button type="button" className="role-view-text" onClick={() => dropSide(item.evidenceId)}>
                      Discard
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <button type="button" className="role-view-text story-editor-add" onClick={() => setLinkRequest(Date.now())}>
          <Plus size={12} aria-hidden="true" /> Add a link
        </button>
        <AchievementProof
          role={role}
          achievementId={achievementId}
          statement={index >= 0 ? role.achievements[index] ?? "" : ""}
          onSaved={onSaved}
          inline
          bare
          formOnly
          addRequest={linkRequest}
        />
      </fieldset>

      <fieldset className="story-editor-group" disabled={busy}>
        <legend>Also appears on</legend>
        {otherRoles.length === 0 ? <p className="role-view-empty">No other jobs yet.</p> : null}
        {otherRoles.map((other) => (
          <label key={other.id} className="story-editor-check">
            <input
              type="checkbox"
              checked={form.alsoOn.includes(other.id)}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  alsoOn: event.target.checked ? [...current.alsoOn, other.id] : current.alsoOn.filter((id) => id !== other.id),
                }))
              }
            />
            {[other.organization, other.title].filter(Boolean).join(" · ") || "A job"}
          </label>
        ))}
      </fieldset>

      <label className="story-editor-check story-editor-feature">
        <input
          type="checkbox"
          checked={form.featured}
          disabled={busy}
          onChange={(event) => setForm((current) => ({ ...current, featured: event.target.checked }))}
        />
        Feature this story on your career page
      </label>

      {suggestion && suggestion.questions.length > 0 ? (
        <div className="story-editor-questions">
          <h4>The assistant couldn't tell from your material:</h4>
          <ul>
            {suggestion.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {checkHash ? (
        <div className="story-editor-check-box" role="group" aria-label="Check this story">
          <h4>Before it goes on your page</h4>
          <ul>
            {CHECKS.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <span className="story-editor-row">
            <button type="button" className="role-view-primary" onClick={() => void decide("confirmed")} disabled={busy}>
              Confirm
            </button>
            <button type="button" className="role-view-ghost" onClick={() => void decide("left-off")} disabled={busy}>
              Leave it off
            </button>
            <button type="button" className="role-view-text" onClick={() => setCheckHash(null)} disabled={busy}>
              Not now
            </button>
          </span>
        </div>
      ) : null}

      {askRemote ? (
        <label className="story-editor-check">
          <input type="checkbox" checked={allowRemote} onChange={(event) => setAllowRemote(event.target.checked)} />
          Vault gist may leave this machine
        </label>
      ) : null}
      {message ? (
        <p className="role-view-error" role="alert">
          {message}
        </p>
      ) : null}
      {note ? (
        <p className="story-editor-note" role="status">
          {note}
        </p>
      ) : null}

      <div className="story-editor-actions">
        <button type="button" className="role-view-ghost" onClick={() => void draft()} disabled={busy || drafting}>
          <Sparkles size={13} aria-hidden="true" /> {drafting ? "Drafting…" : "Help me write this"}
        </button>
        {state === "unchecked" && !checkHash ? (
          <button
            type="button"
            className="role-view-ghost"
            onClick={() => void openCheck()}
            disabled={busy || dirty}
            title={dirty ? "Save the story first" : undefined}
          >
            Check it now
          </button>
        ) : null}
        {state === "left-off" ? (
          <button type="button" className="role-view-ghost" onClick={() => void turnBackOn()} disabled={busy}>
            Turn it back on
          </button>
        ) : null}
        <span className="story-editor-actions-end">
          {story ? (
            <button type="button" className="role-view-text story-editor-remove" onClick={() => void remove()} disabled={busy}>
              Remove story
            </button>
          ) : null}
          <button type="button" className="role-view-primary" onClick={() => void save()} disabled={busy || !dirty}>
            {saving ? "Saving…" : "Save"}
          </button>
        </span>
      </div>
    </div>
  );
}
