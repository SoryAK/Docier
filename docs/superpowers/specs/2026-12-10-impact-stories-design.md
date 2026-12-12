# Impact stories: design

**Status:** agreed in conversation on 2026-12-10, waiting for approval of this
document. Project 3 of the January release (#225); the concept is
`2026-11-27-january-release-design.md`.

## Intent

A resume lists jobs. It can't show **external impact**: a problem the outside
world could see, what you did about it, and how the world responded. An impact
story is that, told in three parts and backed by outside sources where they
exist. Stories are the "wow" people work toward on their career page. History
still leads the page; stories sit inside the jobs they belong to.

Outside sources do two jobs. Some show **the problem was real and mattered**,
even when they never name the person. Others show **the person's part** and the
response. A good story usually has both, but a story can be published with
none.

## Goals

- Grow any achievement on a job into a story: **the problem**, **what I did**,
  **the result**, with numbers and before-and-after photos in the result.
- Use the Linked Evidence already pinned to that achievement as the story's
  sources, each marked as backing the problem or my part.
- Let a story also appear on other jobs, and let one story be featured at the
  top of the career page.
- Show stories inside jobs on the career page: in the preview, on the relay, and
  to agents reading the publication, which get the same approved snapshot.
- Ask the owner, once, before a story goes public and again after it changes.
- Let the assistant draft a story from what Docier already has, for the owner to
  keep, edit or discard.
- Add, read, change and remove a story together, with the same fields to add and
  to change.

## Non-goals

- Turning a Canvas board into a story. That is project 4.
- Nudges that suggest writing a story. That is project 5.
- Judging the content. Docier asks the three questions; it does not decide
  whether something is confidential.
- Publishing the Canvas, or an "Explore the board" view.
- Stories as their own page or record outside a job.

## Anti-goals

These would make it a failure even if it worked:

- **Invented facts.** The assistant never adds a number, name, date or outcome
  the material doesn't contain.
- **A source passed off as the owner's own claim.** Sources are always shown as
  outside material, with outlet and link.
- **A half-written story on the public page.** A draft never shows publicly.
- **Writing the same thing twice.** The achievement and its story are one
  record, not a list line plus a separate story.
- **Something going public without the check.** That includes a story whose
  text changed after it was confirmed.
- **A backup that leaves stories behind.**

## Decisions made in conversation

1. **A story is an achievement grown up, not a separate record.** The
   achievement keeps its place, title, month and wording in the job's list. A
   story adds the three parts to it.
2. **A story can be published without any outside source.** Only the owner sees
   "No outside sources yet", with a way to add one. Readers simply see no
   sources section.
3. **The assistant helps write stories in this release**, through a "Help me
   write this" button in the story editor and the same request in Chat.
4. **Storage: inside the achievement** (approach A below).
5. **Chat offers a button, not a draft.** Chat finds matching achievements and
   offers to open each one's story editor.

## Approaches considered

- **A. Inside the achievement (chosen).** The story's parts live in the
  achievement item in `work_history.achievements_json`. Removing the story or
  deleting the achievement needs no extra bookkeeping, and backup and restore
  carry stories because they already carry achievements. Finding the featured
  story or stories shown on another job means reading every job, which is
  trivial for one person's career. This was picked because it matches "grown
  from an achievement" exactly and avoids the backup gaps this branch just
  closed.
- **B. A table of its own** for stories, plus one for the other jobs a story
  appears on. It is easier to query across jobs, but it has to be kept in step
  with its achievement on every change, and backup and restore have to learn
  about it. Rejected: more code, no gain the owner would see.
- **Dropped early:** a story as a Canvas board (the concept keeps the Canvas
  for sketching, unpublished), and a story as a set of Career Facts (it splits
  one piece of writing into many records for no benefit).

## The record

An achievement item gains an optional `story`. The fields here are the proposal;
the builder may rename them.

```
story?: {
  problem: string          // what was wrong, and who could see it
  action: string           // what I did
  result: string           // what changed
  numbers: Array<{ value: string; label: string }>   // "40%", "fewer returns"
  photos: Array<{ mediaId: string; when: "before" | "after"; caption: string }>
  alsoOn: string[]         // ids of other jobs the story also appears on
  featured: boolean        // at most one story in the whole career
  check: null | {          // the publish check, bound to one exact story
    hash: string
    decision: "confirmed" | "left-off"
    at: string
  }
}
```

- **Ready or draft.** A story is ready when problem, action and result each have
  text. Numbers, photos and sources are optional. A draft is marked as one in
  Career History and never leaves the computer.
- **Sources.** The Linked Evidence pin for an achievement gains
  `side?: "problem" | "response"`. A pin without a side counts as `response` (my
  part), so evidence pinned today keeps working. Sources stay stored with the
  job they were captured on; the story reads the ones pinned to its
  achievement.
- **Photos** come from the job's own photos, pointed at by media id. A photo
  removed from the job drops out of the story. *(My call)* Picking from Gallery
  isn't part of this project: project 2.3 ("Pick photos for a job from
  Gallery") adds Gallery photos to a job, and once it lands the story's picker
  sees them with no extra work. Until then, only the job's own photos.
- **What leaves the computer** *(my call)*: a story never overrides the page's
  existing privacy controls. A photo shows only if it is marked public and the
  page's photos section is on; a source shows only if it is marked public, the
  evidence section is on, and the page isn't anonymous, exactly as today. The
  editor marks a picked photo or source that is private ("Private: won't show
  on your page"), with a way to make it public there. Stories themselves get
  their own section switch in the page settings, on by default.
- **Edits** *(my call)*: the owner's own edits to a job's lines send each
  line's id, so a reworded line keeps its id and with it its title, month,
  links and story; the story then needs its check again. Where lines are edited
  as plain text, an unchanged line keeps its id wherever it moved, and changed
  lines between two unchanged ones keep the old ids in order when as many
  changed as before; otherwise they count as new. A line the owner removes is
  deleted, story included. An achievement is always one line: breaks in its
  wording become spaces.
- **Imports** *(my call)*: a resume import can't say a line was removed on
  purpose. It matches by exact wording, and a line with a story that the
  import doesn't include is kept and flagged in Career History as not in the
  last import, with the normal delete beside it.
- **Also on.** A story belongs to one job, its home. `alsoOn` lists other jobs
  where it also shows. A removed job drops out of `alsoOn`.
- **Featured.** Marking one story featured unmarks any other. Only a ready story
  with a confirmed check can be featured on the public page; the flag stays
  stored either way.
- **Remove the story** clears `story` and the sides on its pins. The
  achievement, its wording and its sources stay. **Deleting the achievement**
  removes everything with it, as it does today.
- **Rules live in `core/`:** readiness, the hash, the sides' default, featured
  being unique, cleaning `alsoOn` and photo ids. Routes and screens call them.

## The check at publish

The concept decided the check: the first time a story goes on the career page,
and after it changes, publishing stops on it once.

- The **hash** covers the achievement's title, wording and month, the three
  parts, numbers, photos and captions and whether each photo is public,
  `alsoOn`, and each public source pinned to it (its title, outlet, date,
  quote and side). *(My call)* Including the achievement and the public flags
  means rewording the line, or making a photo or source public, asks again.
  Featuring or unfeaturing does not change it.
- **Before publishing** *(my call)*: the owner's own preview shows ready stories
  that haven't been checked yet, marked "Not checked yet", so they see a story
  on the page before it can go live. The relay copy and the agent snapshot only
  ever carry confirmed stories. The check can also be done from the story
  editor ("Check it now"), so publishing needn't stop on it.
- When the owner publishes and a ready story's hash doesn't match its stored
  confirmed hash, the publish step shows that story with three statements to
  confirm:
  1. Nothing here is under an NDA or confidential to an employer.
  2. No one can be identified without their consent, children especially.
  3. The sources are public.
- **Confirm** stores `check: { hash, decision: "confirmed" }` and the story goes
  out. **Leave it off** stores `decision: "left-off"` for that hash, and the
  story stays off the page until it changes or the owner turns it back on from
  Career History. Leaving one story off doesn't stop the rest of the publish.
- The publish change list (`describeRelayChanges`) names stories added, changed
  or removed, like other changes.
- The record of the decision follows the existing approval trail: bound to the
  exact story hash, with when and by whom.

## Screens

**Career History, on a job's achievement**

- The achievement row gets a **Story** control: "Write the story" when there is
  none, or "Story · draft" or "Story · ready" when there is one.
- The story editor shows the achievement's title and month, then:
  - **The problem**, **What I did** and **The result** as text boxes;
  - **Numbers** as value-and-label pairs;
  - **Photos**, picked from the job's photos, each marked before or after with
    a caption;
  - **Sources**: the Linked Evidence pinned to this achievement, grouped under
    "The problem was real" and "My part", each movable between the two, with
    the existing add-a-link flow to pin a new one. With none, "No outside
    sources yet";
  - **Also appears on**: the other jobs, as checkboxes;
  - **Feature this story** on the career page;
  - **Help me write this** (below), **Save**, and **Remove story**.
- Adding and changing use this same editor and the same fields.
- An "Also on" job shows the story under its achievements with a "from
  <home job>" label; editing opens the home job's editor.

**The career page (preview, relay and the agent snapshot)**

- Inside a job, a ready and confirmed story (in the owner's preview, any ready
  story, marked "Not checked yet" until confirmed) shows as its achievement line with
  **Read the story**. Opening it shows the three parts, numbers, before-and-after
  photos, and sources as outside material: title, outlet, date, the chosen
  quote, and a link to the original, grouped by side.
- The featured story appears once more at the top of the page, above the
  timeline and map, linking to its place in its job.
- Drafts, stories left off, and empty sections don't appear.
- The published page must work at phone width (ADR 0006).

```
Keystone Packaging · Electrical Maintenance Technician
  • Cut unplanned stops by 30%                  [Read the story ▸]
      The problem    …                (2 outside sources)
      What I did     …
      The result     30% fewer stops · before / after   (1 outside source)
```

## The assistant: draft a story

- A new Agent Run purpose, `draft-story`, beside inspect, extract-facts,
  suggest-reply and command.
- **It reads** the achievement, its job (title, employer, dates, description),
  the sources pinned to it including the private captured copies, and whatever
  the story already says.
- **It writes** a draft for the three parts, numbers only where they appear in
  that material, and suggested sides for sources without one. Each part arrives
  as a suggestion to keep, edit or discard in the editor. Nothing is saved until
  the owner saves, and saving is the normal save with its usual records.
- **Where the material doesn't say,** the draft asks instead of filling in, for
  example "What happened to return rates after the fix?".
- **Data rules are unchanged.** A local model keeps everything on the computer.
  A cloud model uses the existing grant for sending career text; without it, the
  button says so and offers to set it up.
- **In Chat** (decided by the owner): asking for help with a story, such as
  "help me turn the hinge fix into a story", makes Chat list the achievements
  that match, each with an **Open story editor** button. Chat doesn't draft the
  story itself or pick an achievement on its own; drafting happens in the
  editor through "Help me write this". Matching is done locally against the
  achievements' titles and wording, so no extra text goes to a model for it.
- An assistant draft goes through the same check at publish.

## Constraints

- Management logic in `core/`, not in routes or screens (AGENTS.md).
- Create, read, update and remove together; the same fields to add and change.
- A cloud model needs an explicit grant before vault text leaves
  (`docs/agent-authority.md`).
- Publication stays an approved, redacted snapshot; agents get the same one.
- Backup and restore carry everything, checked by a test.
- The desktop app at 1024 × 640 and full screen; the published page at phone
  width.
- Don't name other products in docs or commits.

## Left to the builder

- Exact field names, and how the hash is computed.
- Whether the editor is a side panel, a dialog or an inline expansion in Career
  History, following the existing achievement detail screens.
- How the assistant's suggestions look in the editor, and the prompt.
- How the publish check fits the existing publish dialog.
- The order of work and how it splits into pull requests.
- Test plan beyond: backup and restore round-trip a story; a changed story asks
  again; featuring doesn't; a draft and a left-off story never reach the
  snapshot; the assistant's draft contains no number absent from its material.
