# States audit: tester path (2026-11-28)

Audit copy: http://localhost:5176. Separate database, branch feat/one-preview.

| # | Screen | State | What a person sees | Problem | Rank | From |
|---|---|---|---|---|---|---|
| 1 | First run · Profile | Empty | Grey, disabled Continue with a small grey line under it: "Add your name to continue." | The nudge is easy to miss. The note sits below the button, while the field that needs filling is at the top left. A disabled button can't be clicked to find out why. | Fix before release | User |
| 2 | First run · Profile | Empty | Group labels in small all caps | Reads harder than the rest of the page | Note | Claude |
| 3 | First run · Profile | Empty | Headline placeholder "e.g. Senior Software Engineer" | Office-only example; may put off testers in other kinds of work | Note | Claude |
| 4 | First run · Model | Empty | Continue is grey with no reason given | Nothing says "Choose Local, Cloud or Skip". Same problem as #1, with no note at all. (Clicking Skip moves on by itself, so only Local and Cloud are affected.) | Fix soon | Claude |
| 5 | First run · Model | Empty | "Found qwen3.8:27b" under Local | A raw model name means nothing to most testers. It also only shows because this computer has a model; a tester's machine usually won't, and that case wasn't seen here | Fix soon | Claude |
| 6 | First run · Resume (skipped model) | Empty | Small grey note outside the card: "Without a model, the resume is stored but not read." | The most important fact on the step is the least visible. A tester drops a resume and expects jobs to appear. Same visibility problem as #1 | Fix before release | Claude |
| 7 | First run · Resume | Empty | "It can be done later if now is not the right time." | Doesn't say where "later" is (My Docs? Career History?) | Fix soon | Claude |
| 8 | First run · Resume | Empty | Drop zone: "Drop resumes here, or click to choose" | No accepted file types or size limit shown before you try (audit rule 5) | Fix soon | Claude |
| 9 | First run · Verify | Empty (no resume) | "Add job" and "Add school" are pale grey; the dark button is Continue | The page leads you to skip adding a job and land on an empty Home. The January release leads with history, so the first job is the step that matters here | Fix before release | Claude |
| 10 | First run · Verify | Empty | "Nothing is saved until you continue." in small grey text under the card | Important (leaving loses your entries) but hard to see; same pattern as #1 and #6 | Fix soon | Claude |
| 11 | Welcome card | Empty | Three numbered tiles: "Add your first job", "Build your history", "Build your network" | They look like buttons (icon, card, action wording) but can't be clicked. With an empty career, "Add your first job" is exactly what the tester wants to do | Fix soon | Claude |
| 12 | Home (behind welcome) | Empty | Several icon-only buttons with no name (top bar, menu, chat send) | Screen readers say just "button" (audit rule 6) | Fix soon | Claude |
| 13 | Home | Empty (first open) | The assistant panel is open, showing Chat, and takes a third of the screen | The app shouldn't open with it showing. It crowds the empty Home and pulls attention from adding a first job. Cause: Home.tsx:1234 treats "no saved choice" as open | Fix before release | User |
| 14 | Home · tour stop 1 of 3 | Empty | "Start your story" with three actions at the top of a tall card; the rest of the card is blank white | The empty Home is mostly empty space. It doesn't show what the page becomes (timeline, map, page), which is what the tour text promises. A faint outline of a timeline or map would show it | Fix soon | Claude |
| 15 | Home | Empty | The center column is squeezed between the menu and the open assistant panel | Makes the empty start look cramped and the card tall and thin; closing the panel by default (#13) mostly fixes it | Fix soon | Claude |
| 16 | Tour stop 2 of 3 (Career History) | Empty | The tour card sits over the menu and half-covers "Add your first job" and "Read a resume" | It hides the one action the tour just pointed at | Fix soon | Claude |
| 17 | Tour stop 2 of 3 | Empty | "Open one to change it or add evidence." | With an empty career there's nothing to open. The empty tour should say "Each job you add appears here" | Fix soon | Claude |
| 18 | Tour stop 3 of 3 (My Network) | Empty | Text ends "Add someone to start." and the button says "Add your first job" | The network stop should end on inviting people: the ones they worked with, or anyone they want in their network. A job button there is the wrong action | Fix before release | User |
| 19 | Home | Empty | The "Start your story" card's top edge sits 24px lower than the menu card and the assistant panel; the bottoms line up | The three main cards don't share a top line in the empty state only. Cause: home-center.css:596 gives `.home-center-start` `margin: 1.5rem 0 0`, left over from when it sat on a blank page | Fix before release | User |
| 20 | Home | Empty | Behind the open assistant panel there's a "Recent" card (`.home-story-recent`) in the same spot | With the panel closed (#13), an empty Recent card will show next to "Start your story". Check it at that stop | Check | Claude |
| 21 | New job form | Empty | Start and End are plain text boxes with "YYYY-MM" placeholders | Easy to type a date the form can't read ("March 2019", "3/19"); a month picker or a forgiving reader would help | Fix soon | Claude, user agreed |
| 22 | New job form | Empty | Eight fields, none marked as needed, and Add is enabled while the form is empty | A tester can't tell the minimum to add a job. What Add does with an empty form is checked at the error stop | Check | Claude |
| 23 | New job form | Empty | The dialog isn't marked as a dialog, and its close (×) button has no name | A screen reader doesn't announce a dialog or what × does (audit rule 6) | Fix soon | Claude |
| 24 | Career History | Empty | Two empty-state starts side by side: the list's "No jobs or schools yet" with Add a job / Add a school, and "Start your story" with Add your first job / Add a school / Read a resume | The same two actions twice, under different names ("Add a job" vs "Add your first job"). Pick one place for them (the centered list block of #25) and give the right side a different job, such as reading a resume or showing what the page becomes (#14) | Fix before release | Claude |
| 25 | Career History list | Empty | "No jobs or schools yet." with Add a job / Add a school squeezed at the top of the list card | The add buttons should sit in the center of the empty list, and look a little different (larger, more like a starting point than a toolbar) | Fix before release | User |
| 26 | New job form | Empty | Place is a plain text box | Place should use the map search: suggested addresses appear as you type. The search already exists (web/src/place-search.ts, used by RolePlaces, RoleDetailPanel and first run) but this form (CareerHistoryCard.tsx) doesn't use it | Fix before release | User |
| 27 | Career History | Empty | Search, "All" and "Newest" sit over an empty list | Search and sort with nothing to search or sort. Hide them until there are two or more records | Fix soon | Claude |
| 28 | Career History | Empty | The assistant panel sits in the bottom half of the right column here, but is its own full-height column on Home | It moves between screens. Closed by default (#13) hides it, but when opened it should open in the same place everywhere | Fix soon | Claude |
| 29 | Top bar | Empty | Publish is the strongest button on screen (solid blue) with nothing to publish | It invites a tester to publish an empty page. Keep it quiet until there's at least one job, or have it explain what it needs | Fix before release | Claude |
| 30 | New job form | Empty | Escape closes the form | Works (audit rule 6) | Works | Claude |
| 31 | Preview | Empty | Four stat cards: Jobs 0, Tenure —, Miles traveled 0, Cities 0 | Looks broken, and a visitor would see the same. Hide the numbers until there's a job, and tell the owner (only in the preview) what fills them | Fix before release | Claude |
| 32 | Preview | Empty | A map with no pins, centered on an arbitrary stretch of the northeast US | It reads as "this person is from here". Hide the map until there's a place, or show it without a region | Fix before release | Claude |
| 33 | Preview | Empty | "No career history is on this page." | Correct, but it doesn't tell the owner how to change that. Add "Add a job" or "Add your first job" here; the preview is only seen by the owner | Fix soon | Claude |
| 34 | Preview | Empty | Name card shows Contact, Get to know me, and a location pin icon with no location behind it | Buttons that lead to nothing on an empty page | Fix soon | Claude |
| 35 | Top bar · Preview | Any | Preview opens a small menu: "This window" / "New window" | An extra choice before seeing anything; "This window" could be the click and "New window" a secondary option | Note | Claude |
| 36 | Gallery | Empty | Clicking Gallery opens a line under it in the menu: "No photos yet.", in small text, not indented | Gallery becomes its own page (user's call). Today it's a strip in the menu showing each job's cover photo (HomeNav.tsx GalleryResource), with no way to add photos and no word on where they come from. As a page it can hold all photos, offer Add photos, and have proper empty, one, lots, loading and error states | Fix before release | User |
| 37 | Gallery | Empty | Both Home and Gallery are highlighted in the menu; the middle still shows Home | Goes away once Gallery is a page (#36) | Fix soon | Claude |
| 38 | Preview → Exit preview | Empty | After exiting the preview, the New job form (closed earlier with Escape) was open again | A closed form came back. Not yet reproduced; check that Escape fully closes it | Check | Claude |
| 39 | My Docs | Empty | Centered icon, "No files yet", "Upload evidence, a resume, an offer, or a certificate." | Works: the best empty state so far; says what belongs here | Works | Claude |
| 40 | My Docs | Empty | Upload sits at the top left, away from the centered message | Same as #25: put Upload with the message in the middle while empty, and move it to the header once there are files | Fix soon | Claude |
| 41 | My Docs | Empty | No page title; no file types or size limit | The screen doesn't say "My Docs"; limits only show after a failed upload (rule 5, like #8) | Fix soon | Claude |
| 42 | My Docs | Empty | The message lists "an offer" | Offers belong to Opportunities, hidden for January (#226) | Note | Claude |
| 43 | My Tools | Empty | Title, a line on what goes here, a dashed drop area: "Add your first tool, or add several from photos." | Works: says what it is, offers two ways in, and the drop area covers the page | Works | Claude |
| 44 | My Tools | Empty | "Only you see these." | No longer true: a tool can go on your career page (PR #223). Say "Private unless you put one on your career page." Rule 3 (anything going public shows that it will) | Fix before release | Claude |
| 45 | My Tools | Empty | Add from photos / Add a tool sit at the top right, outside the empty box | Same as #25 and #40. Make it one rule for every screen: while empty, the actions sit with the message | Fix soon | Claude |
| 46 | My Network | Empty | Two empty messages side by side: "No one yet" and "Choose a person — Open someone on the left" | The right half asks you to pick from a list that's empty. While empty, show one centered message across the page | Fix before release | Claude |
| 47 | My Network | Empty | Only "Add person", at the top right | No invite, which you want the tour to end on (#18). The empty network is where "Invite someone you worked with" belongs, next to Add person, in the middle (#45 rule) | Fix before release | Claude (from user's #18) |
| 48 | All pages | Any | Page titles differ: "My Tools" is large, "My Network" small, My Docs has none | One title style for every page | Fix soon | Claude |
| 49 | My Network | Any | The page is laid out as an inbox: a people list on the left and a conversation pane on the right ("continue the conversation") | My Network shouldn't be an inbox (user's call). It's the people you worked with and want in your network; messages are one thing you can do with a person, not the shape of the page | Fix before release | User |

## Proposed fixes

- **#1:** Mark First name as needed where it sits: "First name · needed to continue". Keep Continue clickable. Clicking it with no name moves focus to First name and shows the message under the field, styled as an error. The same pattern applies to the second "Add your name to continue." at Onboarding.tsx:2010 and to every `.onboarding-why` note.
- **#13:** Closed unless the person opened it before: in Home.tsx:1234, `getItem(PANEL_OPEN_KEY) === "1"` instead of `!== "0"`. Anyone who already left it open keeps it open.
- **#19:** Drop the top margin on `.home-center-start` (home-center.css:596) so the card starts on the same line as the menu and the assistant panel, as the full Home does.
- **#18 (user's direction):** End the network stop on an invite action. What exists today: the top-bar **Request** sends a link (through the relay) asking someone for a reference, introduction, recommendation or a general request. "Worked with" requests need a job with that person on it first, so an empty career can't send one yet. Open questions before building: (a) does the invite open the Request composer, or a new, simpler "Invite to my network" link? (b) with the relay off, what does the button do: turn it on, or explain? (c) where does "Add your first job" go once the last stop no longer ends on it?
- **#25:** Empty Career History list: a centered block in the middle of the list card. A short line ("Your jobs and schools go here"), then Add a job (strong) and Add a school (outlined) side by side, a bit larger than toolbar buttons. The toolbar's + stays for later.
- **#26:** Reuse the place search used on a job's Places (`searchPlaces` from web/src/place-search.ts) in the New job form's Place field: suggestions as you type, choosing one fills the address and pins it on the map. With no lookup available, it stays a plain box and says so (lookupNote).
- **#36 (Gallery page):** A design project, not a quick fix; needs its own short design and mocks (the UI issue template asks for three). Questions for then: which photos it holds (job photos only, or also tool photos and images from My Docs); whether a photo can be added on its own and linked to a job later; how it's grouped (by job, by year); which photos go public and how that's shown.
- **#49 (My Network page):** A redesign, like Gallery (#36); needs its own short design and three mocks. What it can draw on today: people with name, organization, role, email and photo; links from a person to the jobs you shared (role_contacts, with "confirmed" when they answered a worked-with request); requests through the relay; approved messages. One direction to put in the mocks: people as cards grouped by the job you shared ("At Acme, 2019–2022: 4 people") plus a group for people not tied to a job, each card showing how you know them and whether they confirmed. Opening a person shows their details, the jobs you shared and your messages. The empty page offers Invite and Add person (#46, #47).

## Empty state: status after the fix pass (branch feat/empty-states, 78be2eb)

- **Fixed:** 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 19, 21, 22, 24, 25, 26, 27, 29, 31, 32, 33, 34, 38, 40, 41, 42, 44, 45, 46, 48. Also fixed: a stray style that hid the Add job label and greyed Add school, and a missing Search/Sort hide in the preview list.
- **Not a problem on a closer look:** 12 (every button has a name), 20 (the "Recent" card is the assistant panel itself), 23 (it is a dialog, and × is named Close).
- **Partly:** 18 (text and button now agree; the invite button waits for the My Network redesign), 47 (Add person is in the middle; invite waits for the redesign).
- **Left for design:** 36 and 37 (Gallery page), 49 (My Network page), 28 (where the assistant panel opens on Career History).
- **Notes left as is:** 2 (all-caps group labels), 35 (Preview's This window / New window menu).

## One record (feat/empty-states, 2026-11-28)

Set up: one job added through the New job form — Registered Nurse, Penn Medicine, Philadelphia (from suggestions), start March 2019, no end.

| # | Screen | What a person sees | Problem | Rank |
|---|---|---|---|---|
| O1 | New job form | Title, Organization, Place, Start, End — no "I work here now" | A job with no end is neither current nor ended; everything downstream guesses | Fix before release |
| O2 | Career History list, Highlights | "Mar 2019 – —" | Double dash reads as a typo; should read "Mar 2019 – now" (current) or "From Mar 2019" | Fix before release |
| O3 | Career stats | Tenure "—" | One dated job has a tenure; "—" looks broken | Fix before release |
| O4 | Career timeline | A small stub at 2019, axis to 2025 | An open job should run to today | Fix soon |
| O5 | Career stats | Jobs 1 and Roles 1 side by side | Two cards saying the same thing at one record | Note |
| O6 | Map | Opens zoomed in on streets with no pin, then jumps out to the region with the pin | Layout/zoom jump when the pin arrives | Fix soon |
| O7 | Career History | "Job added." small grey line above the list | Fine as a confirmation; check it fades | Note |
| O8 | Home map | The only pin sits at the right edge, half cut off | A single pin should be centered | Fix before release |
| O9 | Home, Missing | "Add skills to 1 role", "Add a photo to 1 role"… | With one role, name it: "Add skills to Registered Nurse" | Fix soon |
| O10 | Home, Missing | Each row has a checkbox and a › | Unclear whether the box ticks it off or does nothing; two controls for one step | Fix soon |
| O11 | Home, Highlights | "Nothing written for this role yet." | States a gap without a way to fill it; Missing already says this below | Note |
| O12 | Home | Same Tenure "—", "Mar 2019 – —" and timeline stub as Career History (O2–O4) | — | (see O2–O4) |
| O13 | Preview (both views) | "Miles traveled 0" | The exact case the audit rules name: a zero that reads as a fault. Hide until there are two places | Fix before release |
| O14 | Preview, Recruiter | Highlights: "Nothing written for this role yet." | A note to the owner shown to a visitor; on the published page it reads as a gap | Fix before release |
| O15 | Preview, Recruiter | Pin is private (map hidden), but the job line still says "Philadelphia, PA" and Cities says 1 | Unclear what "private" covers: the pin only, or the place? Owner may think the city is hidden | Fix before release (decide) |
| O16 | Preview, Your preview | Job shows "Only on this preview" in orange | Reads as if the whole job won't publish; it's only the pin | Fix soon |
| O17 | Preview, Your preview | Map zoomed to streets, no pin in view | Same centering problem as O8 | (see O8) |
| O18 | Top bar, every page | After opening Preview and going to My Docs / My Tools / My Network, the bar still says "Exit preview" | Preview mode sticks to pages that aren't the preview | Fix before release |
| O19 | My Docs | The one file shows twice: under "Recently added" and under "All files" | Duplicate at one record; Recently added only helps with many | Fix soon |
| O20 | My Docs | Sort (Newest) over one file | Rule: no sort over one | Fix soon |
| O21 | My Docs | Category "Resume" shows on the card but not in the table | Same file, two descriptions | Note |
| O22 | My Tools | One tool, with Select, New kit, Share, Export CSV, Add from photos, Add a tool, search, and "All 1 / Tool 1" chips | Eight controls over one record; chips and search should wait for more | Fix soon |
| O23 | My Tools | "1 tool · 0 with photos" | A zero total | Fix soon |
| O24 | My Tools | Chip "Tool 1" next to "All 1" | "Tool" as a category name is unclear | Note |
| O25 | New tool form | At a 800px-tall window, Cancel / Add tool sit below the fold inside a short dialog | The main action is hidden until you scroll the right side | Fix soon |
| O26 | Add person form | Title "Add person", button "Save" | Action keeps its name: "Add person" | Fix soon |
| O27 | My Network | One person; right side says "Choose a person — Open someone on the left to continue the conversation." | There's no conversation; the inbox framing again (#49). With one person, open them | Design (#49) |
| O28 | My Network | Jordan Lee at "Penn Medicine" isn't linked to the Penn Medicine job | People and jobs don't meet; part of the My Network design | Design (#49) |
| O29 | Top bar | "Exit preview" also on Home; opening Career History then shows the preview, not the list | Confirms O18: preview mode sticks across pages | (see O18) |
| O30 | Gallery | One job, no photos: "No photos yet." in the menu column | One-photo state not checked (needs a photo upload); Gallery page is being designed (#36) | Design (#36) |
| O31 | Job view, Overview | "Leaving: Add why you left and whether you'd go back" on a job with no end | Asks why you left a job you may still hold (O1) | Fix before release |
| O32 | Job view, Colleagues | Empty, "Add the people you worked with at Penn Medicine", while Jordan Lee (Penn Medicine) sits in My Network | Not suggested, and My Network's Add person has no job field: people added there can't be linked from there | Fix soon / Design (#49) |
| O33 | Job view, Setup | "Equipment" (+ Add the tools…) and "Your own tools" (Stethoscope) side by side; "Link or unlink a tool from the tool itself" | Two places for tools; linking only works from the other side | Fix soon |
| O34 | Job view, Setup | Stethoscope reads "Mine · Tool" | Same unclear "Tool" category as O24 | Note |

### One record — status after commit 0b9b574 (feat/empty-states)

- O1: The form already had "Current role", but below End and out of view. It's now "I work here now" under Start, and End hides when it's on. Fixed.
- O2: A lone date reads "From Mar 2019" / "Until Jun 2022". Fixed.
- O3, O4: Fixed by O1 (Present, tenure and a full timeline bar, checked in the browser).
- O8, O17: The small map inherited the full map's 30rem min-height, so the pin was centered below the card's visible area. Fixed. The O6 jump was also fixed: a saved view that misses every pin now fits the pins, and the map re-measures when its card resizes.
- O9, O10: Missing names the lone job; the fake checkbox is gone. Fixed.
- O13: Miles hidden until there's a distance; three stat cards share the row. Fixed.
- O14: Visitors see nothing for a job with nothing written. Fixed.
- O15: Decided: the city is public, the pin is private. The form says so, and the private-pin note reads "Your page shows the city, not the pin". Fixed.
- O16: Fixed with O15's wording.
- O18, O29: Preview ends when you go to another page. Fixed.
- O19, O20: Fixed. Recently added now shows only with 6+ files.
- O22, O23: Fixed. Share and both Add buttons stay for one tool.
- O25: The form's buttons are sticky. Fixed.
- O26: Fixed.
- O31: Leaving is hidden for a job still held. Fixed.
- Open: O5 (Jobs and Roles both 1, note); O21; O24, O34 (the "Tool" category name); O27, O28, O32 (My Network design #49); O30 (Gallery #36); O33 (Equipment vs Your own tools).
- New: the job's Edit form Place is plain text, with no suggestions and no privacy note, so adding and changing a place use different fields. Fix soon.
