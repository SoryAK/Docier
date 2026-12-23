# History and Activity card prototypes

Clickable mockups for moving History out of the right-side panel and onto the
pages as cards (December 2026). Open any file in a browser; none of them talk
to Docier.

The idea: the right-side panel becomes Chat only. Its History tab becomes a
History card on a job's page, and its Updates tab becomes an Activity card on
Career History's page, so neither fights Chat for room.

| File | What it tries | Verdict |
|------|---------------|---------|
| 01 | History card under Map on a job's page: filters, the latest five by year and month, add a note or milestone; "See all" opens the full list with search and Undo. Activity card under Map on Career History's page: every job's records by Today, Yesterday and This week, each naming its job, and a row opens its job. Chat-only panel. | Didn't keep the panel's look: no switch at the top, no list scrolling inside the card. |
| 02 | The cards are the panel itself. Job card: History \| Updates switch, search with two quiet menus, years that fold with months down the side, a list that scrolls inside the card, and Note \| Milestone at the bottom; Undo shows when you hover a change. Career History card: Activity \| Updates switch, the full-width Recent \| Changes \| Notes \| Milestones switch, search with Job and Sort menus, and the boxed scrolling list from Updates; a row opens its job. | The look is right, but Activity and Updates shouldn't be separate toggles. |
| 03 | As 02, but Career History's card is one Activity list with no toggle: what's live now (current jobs, next shift) leads Recent, then every change, note and milestone. The job card keeps History \| Updates. | Merge the job card the same way. |
| 04 | No toggles anywhere. A job's History card opens with a Now group (the job today, its next shift) in the same folding style as the years, then its years; filtering to one kind hides Now. Career History's Activity is as in 03. | Good; add the suggestions from review. |
| 05 | Round 4 plus: Home gets the same Activity card, since the panel is Chat only everywhere. Every entry opens a window about it: a change shows each field was and now, with Undo this save; a note or milestone opens with the same fields used to add it, to Save or Remove; an achievement offers Open in Achievements; Now and Next shift open the job or the schedule. Activity rows open their job and the entry. One save is one line ("3 changes: title, dates and place"). Undo is no longer on hover. Activity says each day once under Now, Today, Yesterday, This week, Earlier. Pay changes read "Pay changed · only you". A job with no history says what to do. | Approved. Copied to `index.html`. |

`index.html` is round 5, the approved design.
