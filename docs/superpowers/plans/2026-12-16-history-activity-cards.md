# History and Activity cards

**Design:** `web/prototypes/history-card/index.html` (round 5, approved).
**Branch:** feat/career-history-workspace.

The right-side panel becomes Chat only. Its History tab becomes a History card on
a job's page; its Updates tab becomes one Activity card on Career History and on Home.

## Stage A: core

1. `core/role-history.ts`: changes (edits) show under All, in the year they were
   made, labelled Change. The Edits filter stays as Changes.
2. `core/role-edits.ts`: `editChanges(area, keys, before, after)` lists each plain
   field a save changed as `{ label, was, now }`. `RoleEdit.changes` carries it;
   `server/role-edits.ts` fills it. Lists and objects (pay, notes) stay as the summary.
3. `core/career-activity.ts`: `careerActivity(roles, { lens, query, roleId, now })`
   returns groups in order Now, Today, Yesterday, This week, Earlier. Now is each
   current job's summary. Records are each role's history items (not start, end or
   people) plus its changes, dated by the change's time or the item's own date.

## Stage B: cards

1. `RoleHistoryCard` (from `RoleHistoryPanel`): sits under Map on a job's page.
   Title History with a count, a Now group for a current job, years that fold,
   Note | Milestone at the bottom. No Undo or remove on the row: every row opens
   `HistoryEntryDialog`. A job with no history says what to do.
2. `HistoryEntryDialog`: a change shows its summary, was/now per field, and
   Undo this save (or why it can't be undone). A note, milestone or event opens with
   the same fields used to add it (Note | Milestone, text) to Save or Remove. An
   achievement offers Open in Achievements; start, end and people offer Show in the job.
3. `ActivityCard`: Activity title, Recent | Changes | Notes | Milestones, search,
   a job filter, the list by day. A row opens its job and, through a `history`
   focus request, that entry. Under Map on Career History, under the schedule on Home.

## Stage C: Chat-only panel

1. `HomeCenter`: the History and Updates columns and the update window go.
   `liveUpdates` stays for search.
2. Assistant: opening the panel docks chat; the head says Chat, with pop-out and
   close; there is no History tab.
3. Docked chat takes its own column instead of sitting over History's place.

## Left for later

- "Next shift" in the Now group (needs the schedule's data on the job page).
