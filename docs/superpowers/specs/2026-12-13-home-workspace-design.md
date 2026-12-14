# Home as a workspace, with career groups

## Why

Home's center reads as a stack of same-weight boxes holding a little plain information each: four number tiles, Next steps as pills, a timeline, Highlights and a map. Nothing leads, nothing responds to you, and it looks like a poster rather than a desktop app. The occupant wants Home to feel like a workspace about their career: dense, with visible controls, things to select, and a panel that reacts to what they pick.

The timeline should also tell the occupant's story. A career that moved from care work into automation should look like that, in lanes the occupant names.

## Goals

- Home's center becomes a workspace: a slim header strip, a timeline with its own toolbar, a detail panel for the selected role, and Next steps as rows.
- The timeline lays roles out in lanes by the occupant's own **groups** (for example "Technical", "Care").
- Every role can carry an optional group. It is added, read, changed and removed wherever a role is.

## Non-goals

- No change to Career History's own pages, the full Map page, search, or the assistant panel, beyond where a role's group is edited.
- No automatic grouping. Docier does not guess groups, and an AI model does not suggest them.
- No new data on Home beyond groups, a count of schools, and a one-line reason for each next step (see below).

## Anti-goals

- A dashboard of tiles in new colors. If it still reads as boxes with numbers in them, it has failed, however well it works.
- Groups that are required, or that make roles without one look broken.
- Losing anything Home does today: the empty first-day start, the welcome tour's anchors, Next steps' actions, and getting from a role to its full page.

## Constraints

- Management logic lives in `core/`, not in routes or React screens. Lane layout, group normalising and the inspector's choice of role belong in `core/`.
- A field used to add a record is used to change it (AGENTS.md). Group appears in every form that adds a role and every form that changes one.
- Backups must carry the new field. Export reads every column (`server/portability.ts:144`) and restore keeps any column the table has (`:401-405`), so it travels without changes there. The coverage test only checks table names, so a round-trip test for this field is needed.
- Docier's design kit (`@astryxdesign/core`) and its existing colors (navy `#0d345e`, gold `#a78b71`, tan `#ead8b4`) and the Geist font. No new dependencies.
- Releases review the welcome tour and welcome card (AGENTS.md). The tour's `data-tour="overview"`, `"map"` and `"start"` anchors move to their new equivalents.

## Approaches

1. **Two changes, groups first** *(chosen)*. The first change adds groups end to end. The second rebuilds Home on top of real groups. Each can be reviewed and tested alone, and groups are useful by themselves.
2. One change for both. A single review, but large, and a problem in groups would hold up Home.
3. The new Home behind a View-menu switch beside the old one. It allows comparison, but means two Homes to maintain. The clickable mockup already did the comparing.

The occupant also chose **their own groups** over lanes by what Docier already knows (Work and School), and over shipping Work and School first with groups later. Grouped lanes are what make the timeline read as their career.

## Change 1: career groups

**What it is.** An optional, free-text group on a role, such as "Technical". On screen it is called **Group**. In code it is `careerGroup`, stored as `work_history.career_group TEXT NOT NULL DEFAULT ''`, so it isn't confused with the existing `RoleGroups` layout component.

**Storage.** Add the column to the `CREATE TABLE` (`server/db.ts:61`), and with `addColumnIfMissing` for existing databases (as at `server/db.ts:599`). Resume import inserts with an explicit column list (`server/history.ts:139-142`) and leaves it at its default. Role edits are partial updates (`server/work-map.ts:130-180`): the group changes only when the request sends it, so other saves never wipe it.

**Rules** (in `core/`):
- Trimmed, at most 40 characters. Empty means no group.
- Roles whose groups differ only in case or surrounding spaces are in the same group. The lane shows the spelling of the most recently started role in it.
- Allowed for every kind: job, internship and school.

**Where it is edited.** Wherever a role's title and organization are entered by hand:
- Role settings (`web/src/RoleSettings.tsx`): a "Group" row after Kind. It offers the groups already in use as suggestions, and typing a new one is allowed. Career History's Add menu (`CareerHistoryAddMenu.tsx`) creates a blank role and opens role settings, so it is covered here.
- Career History's add form (`web/src/CareerHistoryCard.tsx`), with the same field and suggestions.
- Duplicate review's editable copies (`web/src/DuplicateReview.tsx`, saved in `WorkMap.tsx:665` and `:719`): Group is one of the fields to keep when two copies merge, and can be edited there like title and organization.
- Not in resume import's review step. That step confirms what the resume says, and a resume has no groups. Imported roles get a group afterwards, in role settings.
- Home's detail panel (change 2) shows the group, with Edit opening role settings. The panel has no second editor.
- Clearing the field removes the group. Removing a group from all its roles makes its lane disappear.

**Carried through.**
- The role API (`server/app.ts` POST and PUT `/api/work-map/roles`, and `prepareWorkMapRoleDraft`).
- The work map payload (`WorkMapRole.careerGroup`).
- Backups and restore (`server/portability.ts`).

**Tests.** Core rules (trim, length, case-insensitive sameness), the API round trip, the backup coverage test, and the edit and add forms (add a group, change it, clear it).

## Change 2: Home as a workspace

Reference: the clickable mockup the occupant approved. It lives at `.superpowers/home-workspace.html` in this worktree and is not committed, because it holds the occupant's real roles. What follows replaces the story view of `web/src/HomeCenter.tsx`. The Map stage and Career History's role view are unchanged.

**Header strip** (one row, white, under the window's title bar):
- **Now** (small label), then the current role as "Title · Organization". With several current roles, it shows the most recently started one and "and N more current" as a link to Career History. With none current, it shows "Last: Title · Organization".
- Facts as small pills, counted as today's Home counts them:
  - jobs: `kind === "job"` (`HomeCenter.tsx:628`);
  - time working: `presentCareerHistoryStats().tenure`;
  - places: roles with a place on the map (`HomeCenter.tsx:143`);
  - schools: `kind === "school"`, which is new.

  These counts move into `core/` with the rest of the Home logic.
- Buttons on the right: **Import resume** (today's import action) and **Add role**. Add role opens Career History's Add menu (job, internship or school) and then role settings, as adding works there today.

**Timeline**, on a raised surface with a toolbar:
- The toolbar has the title "Timeline" and a range control: *5 years* · *10 years* · *All*, defaulting to All. It also has one toggle per lane to hide or show it, and a warning pill "N roles without dates" when any role lacks a start date. Clicking the pill selects the first such role.
- Lanes:
  - one lane per group, ordered by the most recent activity in it;
  - then **Work** for jobs and internships with no group;
  - then **School** for schools with no group.
  - Each lane's colour comes from a fixed palette in order: navy, tan, sage, slate, plum, then repeating. A school's bar always has a dashed outline, in its lane's colour. In the ungrouped School lane, that is gold on white.
- Inside a lane, bars are packed into as few rows as possible without overlapping. This lives in `core/`.
- Bars show the organization name when there's room, and the full "Title · Organization · dates" on hover. Bars still running have a soft fade at their right end. A dashed orange **Now** line marks today.
- Clicking a bar selects that role in the detail panel. It no longer navigates away. Bars can be reached with the keyboard: Tab into the timeline, arrow keys between bars, Enter to select.
- The selection belongs to Home alone. It doesn't set the app's focused role (`focusJobId`), so the assistant and the Updates list are unaffected. It lasts while the window is open, and goes back to the default after a reload.

**Detail panel** on the right (about 330 px):
- Shows the selected role. With nothing selected, it shows the most recently started current role, or else the most recently ended one.
- Contents:
  - the lane or group label;
  - the title and organization;
  - dates, length ("3y 11m and counting"), place, and kind;
  - **Highlights** (the role's achievements), with "+ Add";
  - **Place**, a small map with this role's place marked and an Edit link, or "This role has no place yet" with "+ Add";
  - "+ Add" and "Edit" open the role in Career History at that section, through the existing `RoleFocusRequest`. The panel only reads, so adding, changing and removing all stay in one editor;
  - a footer with **Open in Career History** and an edit button that opens role settings.
- An empty section says what to add. For example: "No highlights yet. What did you do here that you're proud of?"
- The panel replaces today's Highlights and Map boxes. The full Map page is reached from the panel's Place section ("Open map").

**Next steps** as a list on a raised surface, under the timeline:
- A header with "Next steps", a count, and "Show all".
- Rows: an icon tile, a label, a one-line reason, and the step's own action on the right. These are today's `NextSteps` steps and actions, which keep going where they go today. A step today has only a label (`HomeCenter.tsx:598-603`), so each kind of step gets a reason line, written in `core/` with the steps (for example "It's marked as ongoing since March 2016").

**Recent stays where it is.** Today's Updates list is the assistant's column: its Updates/Chat switch sits at the top (`HomeCenter.tsx:338-341`), and docked chat lays itself over it (`HomeProforna.tsx:825-837`). That column and its toggle are unchanged. The detail panel is part of the center, to the right of the timeline and Next steps, and the assistant column stays outside it on the far right.

**Fewer borders.** Sections are separated by a tinted work area (`#f5f3f0`) and raised white surfaces with a soft shadow, not outlined boxes.

**Type scale.** Body text 13 px, section titles 14 px, the header's role 15 px. Numbers use tabular figures.

**Empty state.** With no roles, today's first-day start ("Add your first job", "Read a resume", "Add a school") and its preview stay. The header strip shows only the buttons.

**Narrow windows.** When the center is narrower than about 900 px (a small window, or with the assistant column open), the detail panel moves below the timeline, at full width.

**Welcome tour.** Its anchors move:
- `overview` to the header strip and timeline;
- `map` to the detail panel's Place section;
- `start` stays on the empty state.

The tour's text is reviewed for the new layout.

## Left to the builder

- Exact spacing, shadows and icon choices within the scale and colours above.
- How the small place map is drawn: the existing map component at a small size, or a static map image.
- How lane colours are stored. A fixed palette is enough; occupants don't choose colours in this change.

## Calls I made (for the occupant to check)

- The on-screen name is "Group", the limit is 40 characters, and groups that differ only in case are the same group.
- Roles without a group fall into "Work" and "School" lanes, not one "Other" lane.
- The detail panel shows group and edits it through role settings, not inline.
- Recent (Updates) stays in the assistant's column, unchanged, instead of moving under Next steps. The detail panel sits inside the center.
- The default range is All.
- Selecting a role on Home is Home's own. It doesn't change the role the assistant and Updates follow, and it resets on reload.
- The panel only reads: "+ Add" and "Edit" open the role in Career History at that section.
- "Add role" goes through Career History's Add menu and role settings, so its fields are role settings' fields.
- Duplicate review gets the Group field; resume import's review step doesn't.
- A school in a named group takes the lane's colour, with a dashed outline.
- "Places" means roles with a place on the map, as today.
