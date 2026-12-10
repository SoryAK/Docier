# Impact Stories Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an achievement grow into an impact story (the problem, what I did, the result, with numbers, photos and sides on its sources), shown inside its job on the career page after a once-per-change publish check, with the assistant drafting and Chat offering to open the editor.

**Architecture:** The story is an optional `story` on the achievement item already stored in `work_history.achievements_json`; Linked Evidence pins gain a `side`. Rules (ready, hash, cleaning, matching, draft checks) live in a new `core/impact-story.ts`; the server adds story routes, a publish-check step and a `draft-story` assistant purpose; the web adds a story editor in the achievement detail, a check dialog in the publish flow, and story rendering in the preview and relay page.

**Tech Stack:** TypeScript, React 19 + Vite (web), Hono (server), node:sqlite, Vitest, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-10-impact-stories-design.md`

## Global Constraints

- Management logic lives in `core/`, not in routes or React screens (AGENTS.md).
- Create, read, update and remove stay together; the fields used to add a story are the fields used to change it.
- A cloud model needs an explicit grant before vault text leaves (`docs/agent-authority.md`); a local model keeps everything on the computer.
- The publication is an approved, redacted snapshot; agents reading it get the same one.
- A story never overrides the page's privacy controls: a photo shows only if public and the `media` section is on; a source only if public, the `evidence` section is on, and the page isn't anonymous.
- Stories have their own page section, `"stories"`, on by default, including for settings saved before it existed.
- The assistant never adds a number, name, date or outcome the material doesn't contain.
- Drafts and left-off stories never reach the relay copy or the agent snapshot.
- The desktop app is checked at 1024 × 640 and full screen; the published page at phone width (ADR 0006).
- Don't name other products in docs or commits. Commit as the owner, with the `Co-Authored-By` trailer.
- Install with pnpm. Run tests with `node node_modules/vitest/vitest.mjs run <path>`; type-check with `node node_modules/typescript/bin/tsc --noEmit -p .`. Two tests fail on Windows only (`core/web-cleanup.test.ts`, `server/upload-path.test.ts`); nothing else may fail.

## Review Focus

1. **A resume import over achievements that have stories.** Expect each story to stay on its own achievement, or the achievement to be kept and flagged; never a story under another line. Test: Task 2.
2. **A photo or source made private after its story was confirmed.** Expect it to drop off the page, and the story to ask again before it goes out with the change. Test: Task 4.
3. **A job removed that another story lists in "Also on", or a photo removed from the job.** Expect the story to keep working without it. Test: Task 3.
4. **Two stories featured from two windows.** Expect only the last one featured. Test: Task 3.
5. **A model reply that isn't valid JSON, or puts in a number the material doesn't have.** Expect a clear "couldn't draft" or the number dropped, never a saved story. Test: Task 6.

---

### Task 0: Set up the worktree

- [ ] **Step 1:** In `C:\Users\james\Dev\Docier-stories` (branch `feat/impact-stories`), run `pnpm install`.
- [ ] **Step 2:** Run the full suite: `node node_modules/vitest/vitest.mjs run --maxWorkers=3 --testTimeout=40000`. Expected: only the two Windows-only failures.

### Task 1: The story rules in `core/`

**Files:**
- Create: `core/impact-story.ts`
- Test: `core/impact-story.test.ts`

**Interfaces:**
- Produces:
  - `type StoryNumber = { value: string; label: string }`
  - `type StoryPhoto = { mediaId: string; when: "before" | "after"; caption: string }`
  - `type StoryCheck = { hash: string; decision: "confirmed" | "left-off"; at: string }`
  - `type AchievementStory = { problem: string; action: string; result: string; numbers: StoryNumber[]; photos: StoryPhoto[]; alsoOn: string[]; featured: boolean; unmatched?: boolean; check: StoryCheck | null }`
  - `type StorySide = "problem" | "response"`
  - `prepareStory(value: unknown): { ok: true; value: AchievementStory } | { ok: false; error: "story-invalid" | "story-too-long" }`. Trims text; limits: each part 4000 chars, 12 numbers, 12 photos; drops empty numbers; `check` and `unmatched` are never taken from input (kept by the caller).
  - `readStory(value: unknown): AchievementStory | null` for stored JSON (lenient, never throws).
  - `storyReady(story: AchievementStory): boolean`
  - `storySide(pin: { side?: unknown } | null | undefined): StorySide`, defaulting to `"response"`.
  - `cleanStory(story: AchievementStory, roleIds: ReadonlySet<string>, mediaIds: ReadonlySet<string>, homeRoleId: string): AchievementStory` drops `alsoOn` ids not in `roleIds` or equal to the home role, and photos whose `mediaId` isn't in `mediaIds`.
  - `storyHash(input: { title: string; statement: string; date: string; story: AchievementStory; photosPublic: Record<string, boolean>; sources: Array<{ title: string; outlet: string; publishedOn: string; quote: string; side: StorySide }> }): string`. A deterministic string hash (FNV-1a over a canonical JSON, since `core/` also runs in the browser) that ignores `featured`, `check` and `unmatched`.

- [ ] **Step 1: Write the failing tests** in `core/impact-story.test.ts`:
  - `it("is ready only when the problem, what I did and the result are written")`: three non-empty parts → `true`; any blank or whitespace part → `false`; numbers, photos and sources don't matter.
  - `it("reads a pin without a side as my part")`: `storySide(null)`, `storySide({})` and `storySide({ side: "x" })` are `"response"`; `storySide({ side: "problem" })` is `"problem"`.
  - `it("asks again when the story or its achievement changes, but not for featuring")`: the hash changes when the achievement's statement, title or date changes, when a part, number, caption or `alsoOn` changes, when a photo's public flag flips, and when a source's quote or side changes; it does not change when `featured` or `check` changes.
  - `it("drops jobs and photos that are gone")`: `cleanStory` with `alsoOn: ["home", "b", "gone"]`, roles `{home, b}`, home `"home"` → `alsoOn: ["b"]`; a photo with a missing media id is dropped.
  - `it("refuses a story that is too long or malformed")`: a 4001-character part → `story-too-long`; a non-object → `story-invalid`; input `check` and `unmatched` are ignored.
- [ ] **Step 2:** Run `node node_modules/vitest/vitest.mjs run core/impact-story.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `core/impact-story.ts` with the interfaces above.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5:** Commit: "Impact stories have their rules: when one is ready, which side a source backs, and what makes publishing ask again."

### Task 2: Stories ride on achievements, and imports never move them

**Files:**
- Modify: `core/role-achievements.ts` (`RoleAchievement`, `readRoleAchievements`, `reconcileRoleAchievements`)
- Modify: `core/work-map.ts` (`WorkMapRole`: add `achievementStories?: Array<AchievementStory | null>`, same order as `achievements`)
- Modify: `server/work-map.ts` (`roleAchievements` returns `achievementStories`; `updateRoleAchievement` keeps `story`)
- Test: `core/role-achievements.test.ts`, `server/work-map.test.ts`

**Interfaces:**
- Consumes: `AchievementStory`, `readStory` (Task 1).
- Produces: `RoleAchievement` gains `story?: AchievementStory`. `WorkMapRole.achievementStories` as above.

- [ ] **Step 1: Write the failing tests:**
  - core: `it("keeps a stored story when reading achievements")`: an item with a `story` reads back with it, and `changed` is `false`.
  - core: `it("keeps a story with its own line through a reconcile")`: previous `[a "Fixed the hinge" + story, b "Trained techs"]`, lines `["Trained techs", "Fixed the hinge"]` → the story stays on id `a`.
  - core: `it("never hands a story to another line by position")`: previous `[a "Fixed the hinge" + story]`, lines `["Cut stops by 30%"]` → result has a new item for "Cut stops by 30%" without a story, and `a` kept at the end with `story.unmatched === true`. A previous item *without* a story is still reused by position as today.
  - server: `it("keeps the story when an achievement's month or title changes")`: save a story directly in `achievements_json`, call `updateRoleAchievement` with `{ date: "2024-05" }`, and read the story back unchanged.
- [ ] **Step 2:** Run both test files. Expected: the new tests FAIL.
- [ ] **Step 3:** Thread `story` through `withDate`/`keep`, the reconcile rule above, `updateRoleAchievement`, and `roleAchievements` → `achievementStories`.
- [ ] **Step 4:** Run both files. Expected: PASS. Run `server/history.test.ts` too (imports use the reconcile). Expected: PASS.
- [ ] **Step 5:** Commit: "A story stays with its own achievement through edits and resume imports; one whose line can't be matched is kept and flagged."

### Task 3: Add, change and remove a story; sides on sources; one featured

**Files:**
- Create: `server/impact-stories.ts`
- Modify: `server/app.ts` (routes), `core/work-map.ts` (`LinkedEvidence["pin"]` achievement variant gains `side?: StorySide`; `prepareLinkedEvidence` accepts it), `server/work-map.ts` (store and read `side` inside `pin_json`)
- Test: `server/impact-stories.test.ts`, `server/portability.test.ts`

**Interfaces:**
- Consumes: Task 1, Task 2.
- Produces:
  - `saveAchievementStory(db, occupantId, roleId, achievementId, input: JsonObject): AchievementStory`. Runs `prepareStory`, keeps the stored `check`, clears `unmatched`, runs `cleanStory`, and if `featured` is true unfeatures every other story in the career in the same transaction. Records a role edit ("Wrote the story for …" / "Changed the story for …").
  - `removeAchievementStory(db, occupantId, roleId, achievementId): void`. Clears `story` and the `side` on Linked Evidence pinned to that achievement.
  - `setStorySourceSide(db, occupantId, roleId, evidenceId, side: StorySide): void`
  - Routes: `PUT /api/work-map/roles/:id/achievements/:achievementId/story` → `{ story }`; `DELETE` same path → 204; `PUT /api/work-map/roles/:id/linked-evidence/:evidenceId/side` with `{ side }` → 204. Errors: `role-missing`/`achievement-missing` 404, `story-invalid`/`story-too-long` 400.

- [ ] **Step 1: Write the failing tests** in `server/impact-stories.test.ts` (through `createApp(db).request`):
  - `it("adds, reads, changes and removes a story with the same fields")`: PUT a story, GET `/api/work-map` shows it in `achievementStories`; PUT changed text; DELETE; the achievement, its wording and its pinned evidence are still there.
  - `it("features one story at a time")`: feature a story on job A, then one on job B → only B is featured (covers two windows: last write wins).
  - `it("drops jobs and photos that are gone")`: a story with `alsoOn` job C and a photo; delete job C and the photo; GET shows neither, and the story still reads.
  - `it("marks which side a source backs, and forgets it when the story goes")`: set a pinned source's side to `problem`; remove the story; the source is still pinned with no side.
  - In `server/portability.test.ts`: `it("brings a story and its sources' sides back from a backup")`.
- [ ] **Step 2:** Run the two files. Expected: FAIL.
- [ ] **Step 3:** Implement `server/impact-stories.ts`, the routes, and the `side` on pins.
- [ ] **Step 4:** Run the two files. Expected: PASS.
- [ ] **Step 5:** Commit: "Stories can be written, changed and removed on an achievement, sources can be marked as backing the problem or your part, and one story can be featured."

### Task 4: Stories in the snapshot, the preview and the change list

**Files:**
- Modify: `core/work-map.ts` (`WorkMapPublishSection` adds `"stories"`; published role gains `stories: PublishedStory[]`; `WorkMapSnapshot` gains `featuredStory?: { roleId: string; achievementId: string }`; `buildWorkMapSnapshot` gains `previewStories?: boolean`)
- Modify: `server/work-map.ts` (settings: add `"stories"` to the defaults and, like `toolsOffered`, a `storiesOffered` flag that adds it once to settings saved before it existed; pass `previewStories: true` from `previewWorkMapProjection`)
- Modify: `core/projection.ts` (`describeRelayChanges` names stories added, changed or removed)
- Test: `core/work-map.test.ts`, `core/projection.test.ts`, `server/work-map.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces: `type PublishedStory = { achievementId: string; statement: string; title: string; date: string; problem: string; action: string; result: string; numbers: StoryNumber[]; photos: Array<{ url: string; caption: string; when: "before" | "after" }>; sources: Array<PublishedLinkedEvidence & { side: StorySide }>; fromRoleId?: string; checked: boolean }`. `storyHashFor(role: WorkMapRole, achievementId: string): string` exported from `core/work-map.ts` (wraps `storyHash` with that role's media and evidence) for Task 5.

A story is in a role's `stories` when: the `stories` section is on, the page isn't anonymous, the story is ready, and either its check is `confirmed` with the current hash, or `previewStories` is set and it isn't `left-off` for the current hash (then `checked: false`). It appears on its home job and on each `alsoOn` job (with `fromRoleId` set there). Photos and sources follow the existing `media` and `evidence` rules.

- [ ] **Step 1: Write the failing tests** (core, building snapshots from plain roles):
  - `it("publishes a confirmed story and never a draft or a left-off one")`.
  - `it("shows an unchecked ready story only in the owner's preview")`: `checked: false` with `previewStories`, absent without.
  - `it("leaves out a photo or source made private, and asks again")`: confirm, then flip a photo to private → not in the snapshot's photos, and `storyHashFor` differs from the confirmed hash, so the story is no longer published until confirmed again.
  - `it("shows a story on the jobs it also appears on")` and `it("names the featured story only when it is published")`.
  - `it("keeps stories off when the stories section is off")`; server: `it("turns the stories section on once for settings saved before it existed")`.
  - projection: `it("names a story added, changed or removed")`.
- [ ] **Step 2:** Run the files. Expected: FAIL.
- [ ] **Step 3:** Implement as above.
- [ ] **Step 4:** Run the files, then the full suite. Expected: PASS apart from the two Windows-only failures.
- [ ] **Step 5:** Commit: "Your page shows a story inside its job once it's checked, and your preview shows ready stories marked as not checked yet."

### Task 5: The check at publish

**Files:**
- Modify: `server/impact-stories.ts`, `server/app.ts`
- Test: `server/impact-stories.test.ts`

**Interfaces:**
- Consumes: `storyHashFor` (Task 4).
- Produces:
  - `storiesToCheck(db, occupantId): Array<{ roleId: string; achievementId: string; title: string; statement: string; hash: string }>`: ready stories whose check is missing or for another hash, excluding those `left-off` for the current hash.
  - `decideStoryCheck(db, occupantId, roleId, achievementId, input: { hash: string; decision: "confirmed" | "left-off" }): void`. Refuses `hash-stale` (409) if the hash isn't the current one. Records an audit event bound to the hash.
  - `clearStoryCheck(db, occupantId, roleId, achievementId): void` ("Turn it back on": asks at the next publish).
  - Routes: `GET /api/work-map/stories/to-check` → `{ stories }`; `POST /api/work-map/roles/:id/achievements/:achievementId/story/check` with `{ hash, decision }` → 204; `DELETE` same path → 204. `POST /api/work-map/publish` returns `409 { error: "stories-unchecked", stories }` while `storiesToCheck` isn't empty, unless the body has `skipUnchecked: true`, in which case the unchecked stories are left out of this publish only.

- [ ] **Step 1: Write the failing tests:**
  - `it("stops publishing once on a new or changed story")`: publish with a ready unchecked story → 409 with that story; confirm → publish 201 and the snapshot has it; change the story → publish 409 again; feature it → no new stop.
  - `it("leaves a story off until it changes or is turned back on")`: decide `left-off` → publish 201 without it; republish 201 without asking; change it → asks; or `DELETE …/check` → asks.
  - `it("refuses a decision made on an older version of the story")`: decide with a stale hash → 409 `hash-stale`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: "Publishing asks once before a new or changed story goes on your page, and remembers a story you chose to leave off."

### Task 6: The assistant drafts a story

**Files:**
- Modify: `core/agency.ts` (`AGENT_PURPOSES` adds `"draft-story"`; `AgentScope` adds `{ type: "achievement"; roleId: string; achievementId: string }`; `draft-story` requires that scope)
- Modify: `core/impact-story.ts` (draft parsing and checks)
- Modify: `server/agency.ts` (context and result for `draft-story`)
- Test: `core/impact-story.test.ts`, `server/agency.test.ts`

**Interfaces:**
- Produces:
  - `type StoryDraft = { problem: string; action: string; result: string; numbers: StoryNumber[]; sides: Array<{ evidenceId: string; side: StorySide }>; questions: string[] }`
  - `parseStoryDraft(text: string, material: string, evidenceIds: readonly string[]): { ok: true; value: StoryDraft } | { ok: false; error: "draft-unreadable" }`. Reads a JSON object from the reply (fenced or bare); drops any number whose `value` (digits, with `%` or currency) doesn't appear in `material`; drops sides for unknown evidence ids.
  - `AgencyRunResult.run` gains `storyDraft: StoryDraft | null`. The run saves nothing to the career.
  - The context for the model: the achievement (title, statement, date), its job (title, employer, dates, description), the story so far, and each pinned source (title, outlet, date, quote, the captured page text when there is one, id). The system prompt tells it to answer with that JSON, to write in the first person, to use only facts in the material, and to put what's missing in `questions`.
- [ ] **Step 1: Write the failing tests:**
  - core: `it("drops a number the material doesn't contain")`: material "returns fell 40%", draft numbers `40%` and `60%` → only `40%`.
  - core: `it("says it couldn't draft when the reply isn't the expected JSON")`.
  - server (fake `complete`): `it("drafts a story for one achievement and saves nothing")`; `it("won't send career text to a cloud model without the grant")` → `remote-grant-required` as other purposes do.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: "The assistant can draft a story from an achievement, its job and its sources, asks where they don't say, and never adds a number they don't contain."

### Task 7: The story editor in Career History

**Files:**
- Create: `web/src/StoryEditor.tsx`, `web/src/story-editor.css`
- Modify: `web/src/AchievementDetail.tsx` (a Story section: "Write the story", or "Story · draft" / "Story · ready" / "Story · not checked yet" / "Story · left off", opening the editor; a flag for `unmatched`)
- Test: `web/src/StoryEditor.test.tsx`

**Interfaces:**
- Consumes: routes from Tasks 3, 5 and 6; `WorkMapRole.achievementStories`, `storyReady`, `storySide`.
- Produces: `StoryEditor({ role, roles, achievementId, onSaved, onClose }: { role: WorkMapRole; roles: WorkMapRole[]; achievementId: string; onSaved: () => void; onClose: () => void })`.

The editor holds, in order: The problem, What I did, The result; Numbers (value and label pairs); Photos (from `role.media` photos, before/after, caption, "Private: won't show on your page" with **Make public**); Sources grouped "The problem was real" / "My part" with a control to move each, the existing add-a-link flow, and "No outside sources yet" when empty; Also appears on (other jobs); Feature this story; **Help me write this** (runs `draft-story`; each part shows the suggestion with Keep / Discard; questions are listed; without a cloud grant it says so and offers the existing grant setup); **Check it now** (the three statements and Confirm / Leave it off, via Task 5's route); **Turn it back on** for a left-off story (clears the check, so the next publish asks); **Save**; **Remove story** (asks first). Adding and changing use this same editor.

- [ ] **Step 1: Write the failing tests** (with `useRealApp`):
  - `it("writes, saves, reopens and removes a story")`.
  - `it("keeps the assistant's suggestion only when chosen")`: a fake model draft fills suggestions; Discard leaves the box as it was; Keep fills it; nothing is saved until Save.
  - `it("warns about a private photo and makes it public on request")`.
  - `it("checks a story from the editor")`: Check it now → Confirm → the badge reads "Story · ready".
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, then check it in the app at 1024 × 640 and full screen.
- [ ] **Step 5:** Commit: "Each achievement in Career History can grow into a story, written by hand or with the assistant's draft, and checked before it goes public."

### Task 8: The check in the publish flow

**Files:**
- Create: `web/src/StoryCheckDialog.tsx`
- Modify: `web/src/HomeBar.tsx` (the Publish action: on `409 stories-unchecked`, open the dialog; after the decisions, publish again)
- Test: `web/src/StoryCheckDialog.test.tsx`

The dialog shows each story (title and first lines) with the three statements, verbatim from the spec: "Nothing here is under an NDA or confidential to an employer.", "No one can be identified without their consent, children especially.", "The sources are public." Each story has **Confirm** and **Leave it off**; leaving one off doesn't stop the rest. Closing without deciding publishes with `skipUnchecked: true` only if the owner picks **Publish without them**; otherwise nothing is published.

- [ ] **Step 1: Write the failing tests:** `it("asks once per new story, then publishes")`; `it("publishes the rest when one story is left off")`; `it("publishes nothing when closed without a choice")`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: "Publish stops once on a new or changed story with three things to confirm, and you can leave one off and publish the rest."

### Task 9: Stories on the page

**Files:**
- Modify: `web/src/CareerPreviewCenter.tsx` (inside each job, a story's achievement line gets **Read the story**, expanding the three parts, numbers, before/after photos and sources as outside material grouped by side; "Not checked yet" when `checked` is false; "from <job>" when `fromRoleId` is set; the featured story above the timeline)
- Modify: `relay/app.ts` (the same, as server-rendered HTML with `<details>`, no script needed)
- Test: `web/src/CareerPreviewCenter.test.tsx`, `relay/app.test.ts`

Each source shows its title, outlet, date, the chosen quote, and a link to the original, and is never worded as the owner's claim.

- [ ] **Step 1: Write the failing tests:** preview `it("shows a story inside its job, marked when it isn't checked yet")`; relay `it("renders a published story and its outside sources")`, `it("puts the featured story at the top")`, `it("shows no sources section for a story with none")`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, then view a published page at 375 px wide and in the desktop preview.
- [ ] **Step 5:** Commit: "Your career page shows each story inside its job, with its sources marked as outside material, and your featured story at the top."

### Task 10: Chat offers to open a story's editor

**Files:**
- Modify: `core/impact-story.ts` (`matchStoryRequest`)
- Modify: `web/src/HomeProforna.tsx` (below the owner's message, a row of **Open story editor** buttons for the matches), `web/src/Home.tsx` (opening a role's achievement with its story editor open)
- Test: `core/impact-story.test.ts`, `web/src/HomeProforna.test.tsx`

**Interfaces:**
- Produces: `matchStoryRequest(text: string, roles: ReadonlyArray<Pick<WorkMapRole, "id" | "title" | "organization" | "achievements" | "achievementIds" | "achievementTitles">>): Array<{ roleId: string; achievementId: string; label: string }>`. Only when the text mentions a story ("story", "stories"); scores achievements by shared words (ignoring stop words) with their title and wording; returns up to 3, best first; runs on the computer, with nothing sent anywhere.

- [ ] **Step 1: Write the failing tests:** core `it("finds the achievement a story request is about")` ("help me turn the hinge fix into a story" → the "Fixed the cracking hinge" achievement first); `it("offers nothing when the message isn't about a story")`. Web: `it("offers to open the story editor for a match")`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, then the full suite and the type check. Expected: only the two Windows-only failures.
- [ ] **Step 5:** Commit: "Asking Chat for help with a story offers to open that achievement's story editor."
