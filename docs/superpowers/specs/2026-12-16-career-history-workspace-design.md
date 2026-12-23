# Career History as a workspace

Approved from a clickable prototype on 2026-12-16. It is a base to iterate on, not
the last word.

## Why

Opening Career History without picking a role shows Home's content in the middle,
so the page has nothing of its own. Picking a role shows one tall card with six
tabs, so only one part of a job is visible at a time. Every page should be a
workspace you act in, laid out like Home: a main column, and a narrow side column
with the map in its corner.

## Goals

- **Career History's own page** (no role picked): an overview of everything you've
  done, which you can work on in place.
- **A job's page as a workspace:** the same two columns, its parts as cards seen
  together, with its banner kept.
- Both pages use Home's measures: a main column and a 330px side column, 12px gaps,
  white cards on the tinted work area, and 13–14px type.

## Non-goals

- New role data. Every count and card reads what Docier already stores.
- Changing Home.
- Changing the forms behind "Add…" and "Edit". They open what opens today.

## Anti-goals

- **A poster of stats.** Every number on the page filters something or leads somewhere.
- **Cramming.** No rows of pills, and nothing at a size it doesn't need.
- **A different way to pick a role.** Picking one opens its page, as today.

## Career History's own page

**Main column: the Overview card**

- **Title row:** "Overview" on the left. On the right, a three-way switch:
  Timeline, Groups, Organizations.
- **One caption line** under the title: "12 years working · 4 jobs, 1 internship and
  2 schools · 5 organizations · 3 cities".
  - The job, internship and school counts are buttons. Pressing one shows only that
    kind; the other roles dim in the role list, the timeline and the map.
  - Pressing it again, or "Show all", clears the filter.
  - The years, organization and city counts are plain text.
- **Timeline view:** Home's timeline (WorkspaceTimeline), with three additions:
  1. **The kind filter dims bars** that don't match.
  2. **Dragging a bar onto another lane moves the role into that group.** Dropping it
     on the plain Work or School lane takes it out of its group.
  3. **An eye on each group lane** shows or hides that group on the published page.
     Hidden lanes are hatched, and their eye stays visible.

  Range (5y, 10y, All), the undated pill and keyboard selection stay as they are.
- **Groups view:** a row per group with its roles, how many there are and the years
  they cover, and whether the group shows on your page.
  - The row offers Rename, and Hide from page or Show on page.
  - Each role has a "Move to" menu listing every group, "No group", and "New group…".
  - Roles with no group get their own row.
- **Organizations view:** a row per organization with its roles and their span.
  Rename changes that organization on every role that names it.
- **Under the Overview, one quiet line:** "N things to finish in your record",
  with a Show link.
  - Show lists Home's next steps (`homeNextSteps`), one line each.
  - Each line opens the first role it names.

**Side column: the Map card**

- A "Map" heading with the number of cities, and Home's CareerMap at about 160px
  tall, with all roles and the kind filter applied.
- Picking a pin opens that role's page. ⤢ opens the full map, the existing map view.

**Behaviour**

Picking a role anywhere opens its page: the role list, a timeline bar, a Groups or
Organizations row, a pin, or a "things to finish" line.

## A job's page

The page keeps its banner, laid out exactly as today:

- the cover image, the photo count or "Add photos", and Edit;
- the name and rating, with the website and social links at the far right;
- the organization, then the place, the dates and the tenure;
- the at-a-glance row.

**The tabs go away.** Their content becomes cards, in two columns under the banner.

**Main column:**

- **Achievements:** the list as today, with its add, edit and detail behaviour.
- **Description:** the role's story and its reflection, which are today's Overview
  text.
- **Photos & events:** the photo strip and events.

**Side column (330px):**

- **Map:** CareerMap at about 160px, showing this role's places with this role
  selected.
- **Colleagues:** RolePeople.
- **Documents:** RoleDocuments.
- **Places:** RolePlaces.
- **Setup** and **Pay & benefits** (jobs only):
  - Each card is folded to one line with Open. Pay keeps its "only you" lock.
  - Opening one shows today's component in place.

**Behaviour**

- Whatever used to open a tab now scrolls to its card and focuses it: a glance item,
  a search result, the history panel, or `focusRequest {kind: "tab"}`.
- The History panel on the right of the page stays where it is today.
- Under 900px wide, the two columns stack, as Home's do.

## The hidden groups setting

- **Where it lives:** `WorkMapPublicationSettings.hiddenGroups: string[]`, a list of
  career group keys (`careerGroupKey`).
- **What it does:** `buildWorkMapSnapshot` leaves out every role whose group is in
  the list. The left-out roles are gone from the published page, its timeline,
  highlights and map.
- **Defaults and old saves:** the list defaults to `[]`. Older saves read as `[]`.
- **Saving:** `saveWorkMapSettings` keeps the field, trimmed, deduplicated and
  limited to text. It is part of the settings revision and audit, and it survives
  backup and restore, because the table is copied whole.
- **Renaming:** renaming a group carries its hidden state to the new name.

## Renaming across roles

- **Where the plans are made:** in `core/`, by two functions.
  - `planGroupRename(roles, from, to)` and `planOrganizationRename(roles, from, to)`.
  - Each returns the roles to change and their new value, or an error.
  - Errors are: empty name, same name, or (for groups) the name is already taken by
    another group under `careerGroupKey`.
- **The routes:**
  - `POST /api/work-map/groups/rename` and `POST /api/work-map/organizations/rename`,
    each taking `{from, to}`.
  - Each applies its plan in one transaction and records the field edit on each role,
    as a single-role edit does.
  - The group route also renames the hidden-group entry.
- **Moving one role** to another group uses the existing `PUT /api/work-map/roles/:id`
  with the role's basics.

## Approaches considered

1. **A separate Career History page component, and RoleView split into cards.**
   Chosen. It reuses WorkspaceTimeline, CareerMap and the role sections.
2. **Keep RoleView's tabs and only add the Overview.** Rejected: the job page would
   stay one large card, which is the thing being fixed.
3. **A side panel for the picked role, as on Home.** Tried in the prototype and
   rejected: picking a role must open its page.

## Left to the builder

- Card headings, empty-state wording and the exact fold behaviour, within the
  words rules in docs/audit.md.
- Whether the group eye and the Groups row reuse one component.
- How the kind filter is held. Local state is fine, and it resets on leaving the page.
