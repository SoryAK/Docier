import { useEffect, useState } from "react";
import { Dialog } from "@astryxdesign/core/Dialog";
import { X } from "lucide-react";
import { STORY_CHECKS } from "@core/impact-story";
import type { WorkMapRole } from "@core/work-map";
import "./story-editor.css";

/** A story the publish step is waiting on, as the server lists it. */
export type UncheckedStory = { roleId: string; achievementId: string; title: string; statement: string; hash: string };

/** What the owner chose: publish after checking, publish without the unchecked ones, or not publish. */
export type StoryCheckOutcome = "decided" | "skip" | "cancel";

type Decision = "confirmed" | "left-off" | "changed";

const keyOf = (story: UncheckedStory) => `${story.roleId}/${story.achievementId}`;

/**
 * Asks, for each new or changed story, the three things the owner vouches for
 * before it goes on the page. When every story has an answer it reports
 * "decided" and the caller publishes again. Closing early offers to publish
 * without the rest; answers already given stay given.
 */
export function StoryCheckDialog({ stories, onDone }: { stories: UncheckedStory[]; onDone: (outcome: StoryCheckOutcome) => void }) {
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [closing, setClosing] = useState(false);
  const [lines, setLines] = useState<Record<string, string>>({});

  // The first lines of the problem and the result, so each story is recognisable.
  useEffect(() => {
    let live = true;
    void fetch("/api/work-map")
      .then((response) => (response.ok ? (response.json() as Promise<{ roles: WorkMapRole[] }>) : null))
      .then((body) => {
        if (!live || !body) return;
        const found: Record<string, string> = {};
        for (const story of stories) {
          const role = body.roles.find((item) => item.id === story.roleId);
          const index = role?.achievementIds?.indexOf(story.achievementId) ?? -1;
          const text = index < 0 ? null : role?.achievementStories?.[index];
          const first = [text?.problem, text?.result]
            .map((part) => part?.trim().split(/\r?\n/)[0] ?? "")
            .filter(Boolean)
            .map((part) => (part.length > 140 ? `${part.slice(0, 140)}…` : part))
            .join(" ");
          if (first) found[keyOf(story)] = first;
        }
        setLines(found);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [stories]);

  const open = stories.filter((story) => !decisions[keyOf(story)]);

  async function decide(story: UncheckedStory, decision: "confirmed" | "left-off") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/work-map/roles/${story.roleId}/achievements/${story.achievementId}/story/check`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hash: story.hash, decision }),
      });
      if (!response.ok && response.status !== 409) {
        setError("Your answer could not be saved. Try again.");
        return;
      }
      // A story edited since is dropped from this round and asked next time.
      const next = { ...decisions, [keyOf(story)]: response.ok ? decision : ("changed" as const) };
      setDecisions(next);
      // A changed story is still unchecked on the server, so the rest publish without it now.
      if (stories.every((item) => next[keyOf(item)])) onDone(Object.values(next).includes("changed") ? "skip" : "decided");
    } catch {
      setError("Your answer could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      isOpen
      className="story-check-dialog"
      aria-label="Check your stories"
      purpose="form"
      width="min(40rem, calc(100vw - 2rem))"
      maxHeight="min(88dvh, 36rem)"
      padding={0}
      onOpenChange={(next) => {
        if (!next && !busy) setClosing(true);
      }}
    >
      <div className="story-check-body">
        <div className="story-check-head">
          <h2>Before these go on your page</h2>
          <button type="button" className="role-view-text" aria-label="Close" onClick={() => !busy && setClosing(true)}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>
        <p className="story-check-note">Each story is checked once, and again if you change it.</p>
        <ul className="story-check-list">
          {stories.map((story) => {
            const decision = decisions[keyOf(story)];
            const lead = lines[keyOf(story)];
            return (
              <li key={keyOf(story)} className="story-editor-check-box">
                <h3>{story.title || story.statement}</h3>
                {lead ? <p className="story-check-lead">{lead}</p> : null}
                {decision ? (
                  <p role="status">
                    {decision === "confirmed"
                      ? "Confirmed."
                      : decision === "left-off"
                        ? "Left off the page."
                        : "This story changed, so it will be asked again next time."}
                  </p>
                ) : (
                  <>
                    <ul>
                      {STORY_CHECKS.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                    <span className="story-editor-row">
                      <button type="button" className="role-view-primary" disabled={busy} onClick={() => void decide(story, "confirmed")}>
                        Confirm
                      </button>
                      <button type="button" className="role-view-ghost" disabled={busy} onClick={() => void decide(story, "left-off")}>
                        Leave it off
                      </button>
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {error ? (
          <p className="role-view-error" role="alert">
            {error}
          </p>
        ) : null}
        {closing ? (
          <div className="story-check-close" role="group" aria-label="Not everything is decided">
            <p>
              {open.length} {open.length === 1 ? "story is" : "stories are"} still unchecked.
            </p>
            <span className="story-editor-row">
              <button type="button" className="role-view-primary" onClick={() => onDone("skip")}>
                Publish without them
              </button>
              <button type="button" className="role-view-ghost" onClick={() => onDone("cancel")}>
                Don't publish
              </button>
              <button type="button" className="role-view-text" onClick={() => setClosing(false)}>
                Keep checking
              </button>
            </span>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
