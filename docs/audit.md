# Audit rules

These rules cover what a passing test suite can still miss: how a screen looks before anyone has filled it in, what happens with a lot of data, what a visitor can see, and what survives a backup. Every pull request that changes a screen or a record walks them (see the pull request template). Every release walks them across the tester path (see [release.md](release.md)).

Two rules have checks in the merge gate. The others need a person, a browser, and a fresh database.

## 1. Every state, not just the full one

Most new users will see a screen empty or with one record for their first days. Design and check each state:

| State | Set it up with | Look for |
|---|---|---|
| **Empty** | A new database (`DATABASE_PATH=data/audit.sqlite pnpm dev`) | It says what the screen is for and offers the first step. No zeros or blank cards that look broken. |
| **One** | One record | One job, photo or tool still looks deliberate. Totals like "0 miles" read as a start, not a fault. |
| **Typical** | 4–8 records | The everyday case. |
| **Lots** | 40+ records, long names, many photos | Lists scroll, names wrap or cut off cleanly, and nothing slows down or overlaps. Size limits say what to do. |
| **Loading** | A slow network (browser tools) | No flash of stand-in content, such as a placeholder name. The layout doesn't jump when the data arrives. |
| **Error** | A failing request (`useRealApp()` can fail one) | It says what went wrong and what to do next. A failed load clears the old error and the old results. |

Check each state in the app at its smallest window (1024 × 640) and at a full laptop screen. Check the preview and the published page at phone width too: the page is the website, and the app is a desktop app ([ADR 0006](adr/0006-docier-is-a-desktop-app.md)).

Three rules for the empty state, learned from the first audit:

- **Actions sit with the message.** While a screen is empty, its buttons go in the middle with the empty message, not in a toolbar at the edge. They move to the header once there's something there.
- **Each action shows once.** One screen doesn't offer the same step twice under two names.
- **Nothing shows with nothing behind it.** That covers zero totals, a map with no pins, search and sort over an empty list, a button that opens an empty box, and Publish leading with nothing to publish.

## 2. Records come with every action

From [AGENTS.md](../AGENTS.md): anything an occupant can add, they can also read, change and remove. Adding and changing a record use the same fields. A new record type ships with all four actions, or it doesn't ship.

## 3. Private stays private

- The preview and the published page are built from the publish copy (`/api/work-map/preview`), never from the owner's own records. Bio, address and private photos stay out.
- Anything going public shows that it will: a mark, a note, or a preview.
- Before publishing, the owner checks for agreements they're under (an NDA), consent from the people shown (children especially), and that any outside proof is already public.
- Personal data never goes into a URL, a log line, or an error message.
- Areas hidden for a release (`core/release-areas.ts`) stay hidden from navigation, from old links, and from notices.

## 4. Keep and leave

- **Backup covers every record.** *Checked in the merge gate:* `server/portability-coverage.test.ts` fails when a table an occupant owns is left out of the backup without a stated reason. A new table goes into export and restore. If it can't, it goes in `NOT_YET_IN_BACKUP` and an issue gets opened.
- **Older saved data still reads.** When a saved format changes, older rows are upgraded when they're read (as with `toolsOffered` on page settings). Pages published earlier are marked changed once (`pageFormat`), not every time.
- **Restore puts it all back.** After restoring, the photos, the files and the links between records all still work.

## 5. Memory and speed

- **Close what a screen opens.** *Checked in the merge gate:* `core/web-cleanup.test.ts` fails when a web file creates a photo URL, an event listener, an interval, a broadcast channel or an observer and never releases it. Effects also return a cleanup function.
- **Late answers are ignored.** A fetch that comes back after the screen has moved on (the `live` flag pattern) changes nothing.
- **Photos are shrunk before they're stored or published.** Full-size camera files never reach a list or a published page.
- **Lots stays fast.** At the "Lots" size, check that there's no request per row, nothing gets re-sorted on every keystroke, and no list holds all its photos at full size.
- **Size limits are stated.** Uploads have limits (`server/body-limits.ts`), and the screen says the limit before someone hits it.

## 6. Keyboard and screen readers

- Every action works from the keyboard, and the focus is visible.
- Escape closes the open dialog, panel or job, and focus returns to where it was.
- Buttons, sections and fields have names a screen reader can say (`aria-label` where the text alone isn't enough).
- Color is never the only way something is shown.

## 7. Words

- Use plain words in sentence case. Name things the way a user would say them.
- A nudge sits next to what it's about and is as easy to read as the rest of the page. It's never the smallest, greyest line.
- An empty screen invites the first step. An error says what happened and what to do, without apologizing.
- An action keeps its name all the way through: a "Publish" button gives a "Published" result.
- The right side panel is the **assistant panel**, and the conversation in it is **Chat**. **Docier** is only the app's name.
- Don't name another product, project or repository in the interface, the docs or commit messages.

## 8. When something is missing

A screen still makes sense when one of these is missing:
- the relay is off;
- the network is down;
- no map key is set, so there are no pins;
- an import fails halfway.

It says what's missing and how to turn it on. It never shows a blank card or loads forever.

## Reporting an audit

Write it on the pull request, or for a release in the release notes. Use one row per screen and state, and give each problem a ranking:

| Screen | State | What a person sees | Problem | Rank |
|---|---|---|---|---|
| Preview | Empty | Four stat cards reading 0 | Looks broken; doesn't point to adding a job | Fix before release |

Ranks are **Fix before release**, **Fix soon** and **Note**.
