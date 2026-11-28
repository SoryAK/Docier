# One career page preview: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the top-bar Preview shows only what would be published, with what the dark page had; the dark page is deleted.

**Architecture:** in preview mode on Career History, Home stops drawing the list and the centre from the owner's records. It draws them from the publish copy (`GET /api/work-map/preview`), with photos prepared and embedded as they would publish. One provider fetches the copy and holds the shared preview state (audience, open job, search, sort). A list component replaces the Career History card, and a centre component replaces HomeCenter. Pure conversions of the copy live in `core/career-preview.ts`.

**Tech Stack:** React, Vite, vitest + Testing Library, Hono server (unchanged).

**Spec:** issue #227 (decision and checklist). The concept is `docs/superpowers/specs/2026-11-27-january-release-design.md`.

## Global Constraints

- Management logic in `core/`, not in React screens (AGENTS.md).
- pnpm. Web tests are `.tsx` and use `useRealApp()` / `stubBrowser()` from `web/src/test/app-fetch`.
- The preview never reads `/api/work-map` (owner records) for what it shows.
- Copy: "Your preview" / "Recruiter", "Local preview. Nothing has been published.", photo note via `photosLeftOutNote`.
- No other product named in copy, commits or docs.
- Builds on `feat/role-tools-career` (#223); the PR is stacked on it.

## Review Focus

1. A section turned off in publication settings (Skills, Tools, Map, History): its content must not show in the preview. Test in Task 3.
2. A private role photo or unpublished pay/people/notes reaching the preview through the bio card or the job view. Test in Task 4.
3. A school with only an end date: shown as an end date, not a start date. Test in Task 1.
4. The preview can't be built (no page address, no sections): the reason shows in place of the list, and the app still works. Test in Task 3.
5. Leaving preview returns to the owner's normal Career History with its own data. Test in Task 5.

---

### Task 1: Conversions of the publish copy, in core

**Files:**
- Create: `core/career-preview.ts`, `core/career-preview.test.ts`

**Interfaces:**
- Produces:
  - `type PreviewSnapshot = Omit<WorkMapSnapshot, "occupantId">`
  - `previewDates(role: { span: string; kind: WorkMapRole["kind"] }): { startDate: string; endDate: string; isCurrent: boolean }`
  - `previewHistory(snapshot): CareerHistoryItem[]`
  - `previewRoles(snapshot): WorkMapRole[]`, which keeps `description`, `achievements`, `locations` and `media` so highlights, the timeline and the map work
  - `previewChips(role): string[]`

The bodies come from `snapshotHistory`, `datesFromSpan`, `previewMapRoles` and `previewChips` in `web/src/WorkMapPreview.tsx`, with one change. When the span holds a single date and no "Present", a `school` reads it as `endDate`; any other kind reads it as `startDate`.

- [ ] Write the failing tests:
  - `previewDates({span:"2017-01",kind:"school"})` → `{startDate:"",endDate:"2017-01",isCurrent:false}`
  - `previewDates({span:"2021-03 — Present",kind:"job"})` → `{startDate:"2021-03",endDate:"",isCurrent:true}`
  - `previewDates({span:"2015-01 — 2017-01",kind:"job"})` → both dates set
  - `previewRoles` keeps achievements and description
  - `previewHistory` maps the place from `place`, or the first location
  - `previewChips` dedupes case-insensitively
- [ ] Run `pnpm vitest run core/career-preview.test.ts`. Expected: FAIL, module missing.
- [ ] Implement. Run again. Expected: PASS.
- [ ] Commit.

### Task 2: The preview provider

**Files:**
- Create: `web/src/CareerPreviewData.tsx`, `web/src/CareerPreviewData.test.tsx`

**Interfaces:**
- Produces:
  - `CareerPreviewProvider({ active: boolean; revision: number; children })`
  - `useCareerPreview(): CareerPreviewState | null`, which is null when not active
  - `CareerPreviewState = { snapshot: PreviewSnapshot | null; viewSnapshot: PreviewSnapshot | null; publishable: boolean; exactLocations: boolean; mapSettings: MapSettings | null; error: string; leftOut: string; audience: "preview" | "recruiter"; setAudience; selectedId: string | null; setSelectedId }`
  - `viewSnapshot` is `recruiterWorkMapSnapshot(snapshot, exactLocations)` in recruiter mode.
- Loading moves from `WorkMapPreviewPage.loadPreview`: the same error copy, and `embedPublicPhotos` plus `preparePublicPhotos`. It refetches when `revision` changes and on the `PREVIEW_REFRESH` broadcast.

- [ ] Write the failing tests, rendering a consumer under the provider:
  - Inactive: no request to `/api/work-map/preview`, and the hook returns null.
  - Active: snapshot loaded, and a prepared photo is embedded (`fakeCanvas`), as in the old "previews prepared photos" test.
  - With no page address saved: `error` is "Save a page address in Publication settings before previewing."
  - The left-off note names the photo, as in the old "says which photos would be left off" test.
- [ ] Run. FAIL. Implement. Run. PASS. Commit.

### Task 3: The preview list (left card)

**Files:**
- Create: `web/src/CareerPreviewList.tsx`, `web/src/CareerPreviewList.test.tsx`

**Interfaces:**
- Consumes: `useCareerPreview()`, `previewHistory`, `previewChips`.
- Produces: `CareerPreviewList()`, rendered in place of `CareerHistoryCard`.

It contains:
- the heading "Career History" and the audience group ("Your preview" / "Recruiter", `aria-pressed`)
- in "Your preview" mode only, the note "Local preview. Nothing has been published." plus the existing private-visibility, dashed-pin and coarser-pin sentences
- the left-off note, when there is one
- search and sort; rows grouped with `groupCareerHistory`, where a click sets `selectedId`, and in "Your preview" mode the `previewRoleMark` line
- the Skills section (when `sections` has "skills") and the Tools section (when it has "tools"), as the dark page drew them
- `error` in place of the list
- the existing `work-map-preview-*` and `career-history-row` classes, restyled for the light card in `web/src/work-map.css`

- [ ] Write the failing tests (real app):
  - Shows published jobs.
  - With "skills" off in settings, no Skills section; with it on, the skills show (Review Focus 1).
  - Tools section and per-job tool names (moved from the old test).
  - The Recruiter switch hides the "Local preview" note.
  - With no page address, the error shows (Review Focus 4).
- [ ] Run. FAIL. Implement. Run. PASS. Commit.

### Task 4: The preview centre and read-only job view

**Files:**
- Create: `web/src/CareerPreviewCenter.tsx`, `web/src/CareerPreviewCenter.test.tsx`
- Modify: `web/src/HomeCenter.tsx` to export `StoryTimeline` and `storyFeed`

**Interfaces:**
- Consumes: `useCareerPreview()`, `previewRoles`, `previewDates`, `presentCareerHistoryStats`, `StoryTimeline`, `storyFeed`, `CareerMap`.
- Produces: `CareerPreviewCenter()`, rendered in place of `HomeCenter`.

With no job open, it shows stat cards "Jobs", "Tenure", "Miles traveled" and "Cities"; the "Career timeline" and "Highlights" panels (clicks set `selectedId`); and the "Map" panel (only when `sections` has "map"), drawn from `previewRoles(viewSnapshot)` with `publicationMarks` in "Your preview" mode.

With a job open, it shows `PreviewRole` moved from `WorkMapPreview.tsx`: Story, Achievements with evidence, Evidence, tools, chips, Milestones and Media, plus a "Back" button that clears `selectedId`. There is no Edit control.

- [ ] Write the failing tests (real app):
  - The stat cards read "Miles traveled" and "Cities".
  - Opening a job from Highlights shows its Story and achievements, and no button named "Edit".
  - A role photo that isn't public isn't shown, and pay set on the role isn't in the page text (Review Focus 2).
- [ ] Run. FAIL. Implement. Run. PASS. Commit.

### Task 5: Wire into Home, and delete the dark page

**Files:**
- Modify: `web/src/Home.tsx`, `web/src/App.tsx`, `web/src/preview-placement.ts`
- Delete: `WorkMapPreview` and `WorkMapPreviewPage` from `web/src/WorkMapPreview.tsx` (delete the file once everything has moved), and `web/src/WorkMapPreview.test.tsx`
- Test: `web/src/HomePreview.test.tsx`

Wiring:
- `previewing = page === "history" && bioMode === "preview"`.
- Home's return is wrapped in `<CareerPreviewProvider active={previewing} revision={careerRevision}>`.
- While previewing:
  - `HomeNav`'s `history` prop is `<CareerPreviewList />`, and `<CareerPreviewCenter />` replaces `<HomeCenter />`.
  - The bio card reads name, headline and links from the copy's `profile`, and shows only links that are set.
  - Contact, Get to know me and Request location stay.
- Remove `isPreviewWindow`, `previewWindowUrl` and the `previewWindow` branch in `App.tsx`. `#/preview` then falls through to Home.

- [ ] Write the failing test:
  - Render `<Home>` at `#/history?preview=bio` with a job whose pay is set.
  - The pay isn't in the page.
  - "Your preview" is shown.
  - No social icon is shown for a link that isn't set.
  - Leaving preview ("Exit preview") shows the owner's Career History card again (Review Focus 5).
- [ ] Run. FAIL. Implement and delete. Run `pnpm typecheck` and `pnpm test`. Expected: all pass.
- [ ] Commit.

### Task 6: Check in the browser

- [ ] On the dev server, open Preview, "This window":
  - The list, stats, map and job view come from the copy.
  - The Recruiter switch works.
  - `#/preview` opens Home.
- [ ] Record what was checked in the PR body.
