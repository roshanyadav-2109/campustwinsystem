# CampusTwin design principles

The owner's current rules (24 December 2026). All of them are approved and frozen as the reference for the real product. The exact values are in `HANDOFF.md`. The System page, `campustwin/system.html`, shows every piece live. Where an older page differs, this file wins.

## The page
- White page, grey section, white block inside a section. Nothing deeper. No borders, no black outlines, no shadows, except a soft one on what floats (tooltip, dropdown, notice).
- 16 between blocks. Corners 8, tables 2. Edges line up; everything fills the page width.
- Only the bar on the left and the top bar are black.
- An inner page is a title, one row of insights (four at most), filters, then the table.
- No run-on line of details under a title, on a page or in the side panel. What the whole page shares (class, academic year, students, marks entered) stands in one row of compact light grey blocks between the title and the table: small label, stronger value, no icons. In the side panel it is in the list of facts. A line is dropped where the page already says it.
- A hint for typing, such as AB and EX in marks, is not page text. It shows as a small note beside the box in use, never over that box or the next one, and is read aloud with it.

## Colour
- Text is black. Never grey.
- Red has three uses: main buttons, problems, and the star of a required field. The mark in the black bar is red too. Green is for good, and there is one green, the bright one of the ticks (#34C759); no dark green anywhere. As a figure it is bold, 16, with a solid arrow. Both go on the figure, arrow or icon, never on a line of words. A problem without a figure: a red icon and black words.
- Blue is for graphs, today, leave, quick links, what is chosen, ticked boxes and round marks, and the open page in the second menu. Graphs are never green.
- Yellow is never an interface colour; it only appears inside drawn pictures.

## Chosen
- One flat soft sky (#D9EDFF) and a bold black label, everywhere: blocks in To do, choices in forms, tabs, ticks, chosen table rows, page numbers. No fade, line, shine or shadow. It is softer than the quick links. A choice under the pointer is a much lighter sky.
- One of several in a form also has a small round mark; any of several has a tick box: filled blue (#0F62FE) with a white tick, or a white dash when only some rows are chosen. Round marks are the same blue. Empty ones have a thin grey edge.
- Blue means chosen. Green means on, or done: a switch that is on, and the round tick of a result (present, paid, submitted). A green tick is never a choice.
- The darker grey belongs to table headings, and to the round arrow button of a row that is open.
- The blue fade with its short bar is only for the open page in the second menu.
- The black bar is plain: filled white icon, white label, a small solid red mark at the edge. No glow, no fade.
- A changed filter turns bold and "Clear" appears.

## Buttons
- Main: one deep red. One on a page, two at most; one in a side panel, a question or a form. Grey: side jobs such as Download, Print and Message. Plain: leaving and cancelling.
- All states share one size and place, and fade into each other: ready is red; not yet, sending, done and failed are light grey (white in a grey section) with black words. Done has the round green tick, failed a red arrow. Done cannot be pressed.
- Delete on a page is grey with a red bin. Only the question after it has a red button, and that button names what goes away; "Keep" stands beside it.
- An icon alone only for well-known jobs; its name shows on hover and on keyboard focus.

## Menus
- The black bar holds the sections. The white second menu is names only: no icons, figures, dots or badges. The six daily pages are the first group, then the section's pages in their groups. Every name and heading starts on one left edge, and the menu is as wide as its longest name needs. All in view, nothing folded.
- CampusTwin is for students, parents, teachers, heads of department, heads of institution and the exam cell. Transport, hostel, mess, gate, store, accounts, HR and front desk staff work in the other Eternity products and never appear here, not even as an example.
- A role with up to seven pages has them in the black bar and no second menu, so its page is wider. A work screen such as marks entry hides the second menu.
- No "back" line above a title. Where the second menu shows, it says where you are. Only where it is hidden (marks entry) or a record was opened from a list, one small round arrow button stands left of the title, without words; its name is "Back to Marks". The list comes back with its filters and its place on the page, and marks not saved are asked about first.
- An example page shows the person who uses it, with that person's menus: a teacher's page has a teacher signed in.
- TALK opens the institution's own TALK site in a new page.

## Tables and lists
- Simple tables: grey heading row, lighter label column, white cells, fine vertical lines, no horizontal lines, 48 high rows. A date is written once per day.
- Tables fill the width. Repeated tables on a page share their columns.
- A row ends in a small round button with an arrow and opens the side panel. The button is plain: light grey on the white page, white in a grey section, a step darker under the pointer, the chosen grey while open. In the rows of a table, only ticks and crosses have colour. The whole row can be pressed.
- Things that are not a table (notices, to do, activity, classes today) stay lists.
- Sorting is on the heading. Ticked rows bring their actions in place of the filters. Download and Print stand at the right end above the table.
- Your own records use Show more. Lists over 100 that staff work through use numbered pages.
- A box to type marks in has a light grey fill with a little white around it, in its white cell; no outline until it is in use. The total is counted, not typed, so it has no fill. Marks sent for approval can only be read, and lose the fill.
- Empty, loading and failed keep the heading, so the page does not jump.

## Figures and graphs
- Several series: dark, middle and light blue, three at most, named at the line's end. More than that is a table.
- No donut. Parts of a whole are one bar and its list, four parts at most.
- A rise that is bad is red.

## Status
- Settled: tick or cross alone in a list, with its word in the details. Someone must act: a red mark and the word. Still open, or over: the word alone. The full list of words is on the System page.

## Details and forms
- Details open in the side panel. A dialog only asks to confirm. Nothing opens inside a card.
- Grey fields, label above, a red star on every field that must be filled (only the star is red), nothing on the others. A problem is a red mark and black words under its field, saying what to do. Read-only has no field behind it.
- Up to five choices are shown, up to fifteen are a list, more are a list that can be searched.
- A switch turns something on or off: bright green (#34C759) when on, mid grey when off, white knob, and the word On or Off beside it. Saving and disabled switches still show which side they are on. The slide is short and stops for reduced motion. Turning off something people use asks first and says who loses it; turning on never asks. If it could not be saved, the switch goes back and says so. On a long form, Save stays in view.
- Ask only for what the product needs.

## Words
- Plain, short words. No subtitles, no filler, no explaining lines. If a picture is enough, do not also write it.
- Never suggest skipping classes. Say how many more are needed.
- No dots or bars between bits of text. No sparkles.

## Icons
- Hugeicons, the free rounded line set (MIT licence, kept beside the icons). Only the ones in use are shipped. One icon for one idea; the list is on the System page. The line looks equally thick at every size.
- In the black bar the open section has a slightly heavier, pure white icon. The round signs for present, absent and leave are our own.
- No Apple, Lucide or Phosphor icons.

## Files
- A file shows the icon of its real type, 24 in lists and 32 where it is chosen or looked at, with its name beside it. A picture shows itself.
- One complete family per institution, chosen by how it signs in: Google's file icons, Microsoft's file icons, or our own coloured ones where there is neither. A link to Google Docs, Sheets, Slides or Forms has its own icon in every family; any other file kept in Google Drive shows the Drive logo. Zoho files use the icon for any other file until Zoho sends its own.
- Company icons are unaltered files from the company's own address, kept on our side. Sources, terms and the permission: `assets/icons/files/SOURCES.md`. Never redrawn, never from an icon site, never as decoration or to suggest a partnership. Licence notes do not go on a page.
- An email button is our ordinary mail icon, not a company logo.

## Truth
- Every page, figure, column and action exists in the product or can be counted from its data. Decide for schools, colleges and universities separately.
- Marks have no class average; attendance does. A course can have its own attendance minimum.
- No real people's phone numbers, no real logos, nothing shown as signed.

## Access
- Works with the keyboard, with a clear focus ring for keyboard users only. Nothing depends on colour alone.
- Motion is short and stops when the person asks for less motion.

## Screens
- Drawn for 1440, checked at 1280 and 1920. The menus keep their width; the page takes the rest.
- Mobile is not designed yet. It needs its own design, not a narrower page.
