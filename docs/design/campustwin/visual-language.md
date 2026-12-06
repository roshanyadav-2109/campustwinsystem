# CampusTwin visual language (desktop, Dec 2026)

Tokens live in `src/ui/ct.css`. This page sets how they are used.

## Who we design for
Office clerks, teachers, principals and parents, many of them women, many working on a shared PC or on a phone between other tasks.
- **Low mental load.** Each card answers one question, and the next step is one click away. Nothing needs decoding.
- **Calm about problems.** Something that needs action gets a small amber dot and a plain sentence saying what to do. No red banners, no alarm words, nothing that blames.
- **Being in control.** A clear "all clear" when nothing is waiting, a confirmation after every save, no dead ends (every empty state has a way forward).
- **Respect for time.** The answer is on the first screen at 1440×900, without scrolling.
- **Warm, not cute.** Friendly short words and soft, confident shapes. No pink or "feminine" styling, no mascots, no emoji.
- **First visit, no training.** Picture a school office clerk or a parent who has never seen CampusTwin but uses WhatsApp, Google Pay/PhonePe, YouTube, Gmail and Instagram every day. Borrow what she already knows: search at the top, a bell for alerts, a plus for "new", one big primary action, a clear back, plain words, and a bottom tab bar on the phone. No jargon, no hidden gestures, nothing that needs "you'll learn it with training".
- **The test for every screen:** could she do the main task on her first visit, without help?

## Principles
1. **Picture first, then the figure, then the words.** A card shows one figure and one small visual. Labels are 1 to 3 words. No sentences in cards.
2. **Every element earns its place.** No figure appears without a decision behind it. Zeros stay quiet and grey, they are never celebrated or styled as alarms.
3. **One accent at a time.** Ink carries the data. Crimson only marks where you are (selected nav, selected tab, focus). Amber means "needs you". Green means "done or healthy".

## Cards (superseded by R3 below where they differ)
- White `#fff` on canvas `#f3f4f7`, **1px border `#e5e7eb`, radius 12px, no shadow.** Shadow only on things that float (menus, dialogs): `--ct-shadow-pop`.
- Clickable card: hover border `#d3d6dc` plus a 120 ms background change to `#fafbfc`. No lift.
- Padding 20px. Head row: 16px icon (ink-2) + 14px/600 title, a quiet link on the right ("Open" with a chevron). Gap 16px between cards.
- Grid: 12 columns, max width 1240px. Home uses a wide 8/4 split on top and 4/4/4 below.

## Type scale (superseded by R3: Inter everywhere)
| Use | Font | Size / weight |
|---|---|---|
| Page title | Reddit Sans | 26 / 700, -0.01em |
| Card title | Geist | 14 / 600 |
| Hero figure | Reddit Sans | 34 / 600, tabular, -0.02em |
| Figure | Reddit Sans | 24 / 600, tabular |
| Body | Geist | 14 / 400 |
| Meta, legends | Geist | 12 / 500, `#77777f` |
| Codes (admission, receipt) | IBM Plex Mono | 12 / 400 |
No uppercase tracked labels. Indian digit grouping (`en-IN`), rupee sign, no paise on Home.

## Data visualisation (colours superseded by R3)
| Figure | Visual |
|---|---|
| Money or count over time | 30 columns filling the card width, 4px gap, 88px tall, no axes, a hairline baseline. Past = `#d3d6dc`, today = ink. Date and value show on hover. With no data: the faded baseline plus one line saying so and the next step. |
| Change vs last period | Arrow glyph + % in green (up) or ink-2 (down). Never red for a dip. |
| Parts of a whole (pipeline, status) | One 8px split bar with 2px gaps, radius 4, plus a legend of dots and numbers under it. |
| Progress to a total | 6px track `#eceef2`, fill ink (green at 100%). Label "12 of 40". |
| A few discrete things (buses, rooms ≤ 40) | Unit squares, 14px, radius 3: ink = active, `#e4e6eb` = idle, amber = needs a look. |
| A lone count with no context | Just the number. No fake chart. |
Data palette (sequential ink): `#17171a`, `#5b5b63`, `#a3a3ab`, `#d3d6dc`. Status: ok `#1d7a46`, warn `#a6620c`. Crimson never encodes data.

## Motion
- Columns and bars grow from the baseline on first paint: 420 ms, `cubic-bezier(.2,.7,.2,1)`, staggered 12 ms per column. Hover and colour changes 120 ms.
- An "all clear" state gets a single green check that draws in (300 ms). Nothing loops except the loading shimmer.
- `prefers-reduced-motion`: everything is static.

## Empty and loading
- Empty: a short friendly line plus the next step ("Nothing is waiting. You're all caught up."), never a blank card.
- Loading: the outline of the real layout in warm paper (`.ct-skel`) with the same card borders and grid, so nothing jumps when data arrives.

## Decisions (rulings, carried out as written across the app)
1. **Cards: border, not shadow.** Every card is `.ct-card` (1px `#e5e7eb`, 12px radius, white on canvas). Stop using Astryx `Card elevation` and any resting shadow.
2. **One figure, one visual, short labels.** Every number on an overview has a visual from the table above, or stands alone. Stop writing sentences in cards and stop rows of identical KPI boxes.
3. **Nothing hidden.** Row actions (Profile, Edit) are always visible, quiet until hovered. Stop hover-only controls and icon-only buttons without a label.
4. **Zeros and empties are calm.** Zero figures are faint grey; empty cards say so in plain words with one next step. Stop red or amber for "nothing yet", and stop blank cards.
5. **Astryx stays as the base for inputs, dialogs, menus, tooltips and tabs** (accessible behaviour we should not rebuild). Page layout, cards and data visuals are ours, in `src/ui/ct.css`. Stop pulling Astryx layout components into pages.
6. **Icons: pending owner examples (I1).** Interim: only `console/icons.tsx`, no libraries, no new glyphs beyond what a change strictly needs.
7. **Order of redesign (desktop):** Home → Students → Fees (collect, day end, dues) → Attendance → Admissions → Exams/marks → Transport → Settings. Each page passes the first-visit test before the next starts.
8. **Phone comes after desktop and is designed on its own:** bottom tab bar (Home, Students, Fees, Search, More), one primary action per screen, cards become full-width lists, no tables, no hover anything. Parents and students get a phone-first Home with today's answer at the top.
9. **Shell:** keep the charcoal strip and paper panel. The panel drops single-item groups (Home → "Dashboard" alone is noise); when an area has one page, the panel folds away. The top bar keeps search, bell and the app grid; the grid gets a label tooltip.
10. **Legacy colour tokens go.** Blue `#0F6CBD` links and old `ink-*`/`hair`/`panel` classes are replaced by `--ct-*` tokens as each page moves over.

## Icons and illustrations (Decisions, Dec 2026)
Colours here use the cool neutral greys (canvas `#f3f4f7`, paper `#f5f6f8`, hover `#eceef2`, selected `#e4e6eb`, line `#e5e7eb`, strong line `#d3d6dc`). No warm, cream or yellow tones. Gold `#e0a526` belongs to Twin only and never appears in icons or illustrations.

### I1. Icons: PENDING OWNER EXAMPLES
> On hold (Dec 2026): the owner finds the current line icons generic and will share examples from phone apps. Until then, draw no new icons and add none beyond what a change strictly needs. The rules below are the interim ones, not a ruling.

#### Interim: line icons on a 20px grid
- **The base is `src/components/console/icons.tsx`.** Every new glyph is added there; nothing comes from a library.
- **Grid:** 20×20 with a 2px safe area. 1.5 stroke, square caps, mitred joins, no rounded corners except true circles. Shapes are built from straight lines and plain arcs, with no decorative detail.
- **Sizes.** Desktop: 16px inline (card heads, rows, buttons) and 20px on the icon strip. Phone: 24px in the tab bar and 20px in rows, rendered from the same 20-grid source (no separate drawings).
- **States.** Inactive icons are line icons in `#5b6170`. On the desktop strip, the selected icon is white with the crimson marker. On a selected phone tab, the icon switches to its **filled variant** (solid ink `#17171a` with details knocked out) and the label turns 600 weight, the way WhatsApp and GPay do it. Filled variants exist only for the phone tab icons.
- **Colour:** one colour per icon, always `currentColor`. Status icons take the status colour: ok `#1d7a46`, warn `#a6620c`, bad `#c2410c`. No multi-colour or duotone icons. Crimson appears only on the selected marker, never on an icon.
- **Labels:** every icon in navigation has a text label (strip, tabs). An icon-only button needs a tooltip and an `aria-label`.

### I2. Illustrations: flat and geometric, objects only
- **Allowed:** empty states, success moments, first-run and onboarding, offline and error pages, and the phone app's welcome.
- **Never:** work screens, tables, forms, dashboards with data, or next to figures. When data exists, the illustration goes away.
- **Style:** flat geometric shapes from school-office life (register, receipt, bus, ID card, calendar, books, envelope, bell). Use a slight top-down 3/4 view and 2 tones per surface (light face, darker side) to suggest depth. No gradients, glow, textures, sparkles or confetti. Ink details are drawn as 2px lines at 512px. Keep detail low, about 3 to 6 objects.
- **No people, faces, eyes, hands or mascots.** Twin keeps its own living-cell avatar and never appears in these illustrations.
- **Palette and share of each image:**

| Role | Hex | Share |
|---|---|---|
| Light cool greys (surfaces) | `#f3f4f7`, `#e4e6eb`, `#d3d6dc` | 45–55% |
| White (highlights, paper) | `#ffffff` | 10–15% |
| Slate (sides, shadows) | `#5b6170` | 8–12% |
| Ink (key lines and details) | `#17171a` | 5–10% |
| Steel blue (the one supporting hue) | `#6b84a8`, light `#d6dfeb` | 10–15% |
| Crimson brand accent (one small object) | `#c8102e` | ≤ 4% |
| Status, only where it means something | ok `#1d7a46` (success), warn `#a6620c` (offline), bad `#c2410c` (error) | ≤ 8% |

- **Background:** transparent. A soft ellipse floor shadow in `#e4e6eb` is the only grounding.
- **Sizes.** Desktop empty state 160×120. Success 96×96. Onboarding and error pages 320×240. Phone empty state 200×150 and welcome 280×210. Source files are 4:3 (success is 1:1).

### I3. What we need
**Icons.** The ones marked ✓ already exist; the rest are to draw.
- Menu areas: home ✓, students ✓, staff ✓, guardians ✓, fees ✓, admissions ✓, attendance ✓, exams ✓, classes ✓, calendar ✓, transport ✓, library ✓, announcements ✓, front desk (visitor ✓), settings ✓, campuses ✓, hostel, health, reports, apps grid.
- Actions: search ✓, plus (new ✓), bell, edit, delete, download, upload, print, share, filter, sort, more (three dots), close, back (arrow-left), chevrons ✓, external ✓, call, chat, mail, camera, clock, receipt, ID card ✓, help, sign-out ✓.
- Status: check ✓, check-circle, alert ✓, x-circle, info ✓, pending (clock), offline (cloud-off), lock.
- Phone tabs, each with line and filled variants. Staff: Home, Students, Fees, Search, More. Parent and student: Home, Attendance, Fees, Notices, More.

**Illustrations.**
- Empty states: E1 students, E2 staff, E3 receipts, E4 dues all paid, E5 attendance not started, E6 marks, E7 enquiries, E8 buses, E9 library, E10 notices, E11 events, E12 search with no results, E13 requests (inbox zero), E14 documents, E15 reports.
- Success: S1 fee collected, S2 saved, S3 all caught up, S4 attendance done, S5 import complete.
- Offline and errors: X1 no internet, X2 something went wrong, X3 page not found, X4 no access.
- First run: F1 welcome to CampusTwin, F2 add your students (import), F3 invite staff, F4 connect online payments, F5 parent's first visit.

### I4. ChatGPT prompts
**Output:** SVG where possible, otherwise a transparent PNG at 512px. One item per image, on a plain background, with no text in the image.

**Master icon prompt (paste first):**
> Design a single UI icon for an enterprise education platform (schools, colleges and universities). Line icon on a 20×20 grid with a 2px safe margin, stroke 1.5 at 20px, square line caps, mitred joins, no rounded corners except true circles, no fill, single colour #17171a on a transparent background. Geometric, minimal, built from straight lines and simple arcs, with the same visual weight as Google Material Symbols Sharp. No shading, no gradient, no text, no 3D, no extra decoration. Output as a clean SVG (viewBox 0 0 20 20, stroke paths only), or a transparent PNG at 512px. One icon only, centred.

For a **filled variant**, add: "Filled variant: the main shape is solid #17171a and inner details are cut out (transparent)."

**Master illustration prompt (paste first):**
> Flat geometric illustration for an enterprise education platform (schools, colleges and universities), used in an empty state. Slight top-down 3/4 view, 3 to 6 simple objects from education campus and office life, two tones per surface for depth, crisp 2px ink detail lines (#17171a) at 512px. Palette only: cool greys #f3f4f7 #e4e6eb #d3d6dc, white #ffffff, slate #5b6170, steel blue #6b84a8 and #d6dfeb, and exactly one small object in crimson #c8102e (under 4% of the image). No people, faces, eyes, hands, mascots or animals. No gradients, glow, sparkles, confetti, texture or text. Transparent background with a soft #e4e6eb ellipse shadow under the objects. Calm, confident, uncluttered, the same family as the rest of the set. Output SVG if possible, otherwise a transparent PNG, 4:3, 512px wide. One illustration only.

**Per-item prompts.** Paste the master first, then one line:
Icons:
1. hostel: a bed seen from the side with a headboard.
2. health: a medical cross inside a rounded-square outline.
3. reports: three vertical bars of rising height on a baseline.
4. apps grid: a 3×3 grid of small squares.
5. bell: a notification bell with a short clapper line.
6. edit: a pencil at 45° with a short line underneath.
7. delete: a trash can with a lid and two inner lines.
8. download: an arrow pointing down into an open tray.
9. upload: an arrow pointing up out of an open tray.
10. print: a printer with a sheet coming out.
11. share: three nodes joined by two lines.
12. filter: a funnel.
13. sort: an up arrow and a down arrow side by side.
14. more: three dots in a horizontal row.
15. close: an X.
16. back: an arrow pointing left.
17. call: a phone handset.
18. chat: a speech bubble with a tail at the bottom left.
19. mail: an envelope.
20. camera: a camera body with a round lens.
21. clock: a clock face with two hands.
22. receipt: a paper receipt with a zigzag bottom edge and two lines.
23. help: a question mark inside a circle.
24. check-circle: a check mark inside a circle.
25. x-circle: an X inside a circle.
26. cloud-off: a cloud with a diagonal slash.
27. lock: a padlock.
28–37. Phone tabs (Home, Students, Fees, Search, More, Attendance, Notices): use the existing line glyph, then the filled-variant line.

Illustrations:
- E1: a class register book lying open with an empty page, a pencil and an ID card.
- E2: an empty staff-room chair beside a desk with a lanyard on it.
- E3: a receipt book with blank receipts and a crimson rubber stamp.
- E4: a receipt with a green check (#1d7a46) and a closed cash box.
- E5: an open attendance register with empty tick boxes and a pen.
- E6: an answer sheet and a closed report card folder.
- E7: an enquiry form on a clipboard beside a telephone.
- E8: a campus bus parked beside a bus stop sign.
- E9: neatly stacked books with one crimson book.
- E10: a notice board with empty pinned sheets.
- E11: a desk calendar with blank dates.
- E12: a magnifying glass over a blank sheet.
- E13: an empty inbox tray with one envelope beside it.
- E14: a folder with blank documents.
- E15: a clipboard with an empty bar chart outline.
- S1: a receipt with a green check (#1d7a46) and coins stacked neatly. Square 1:1.
- S2: a document with a green check badge. Square 1:1.
- S3: a tidy desk with an empty tray and a green check. Square 1:1.
- S4: a closed register with a green check bookmark. Square 1:1.
- S5: a box of files flowing into a folder, with a green check. Square 1:1.
- X1: a Wi-Fi router with an amber (#a6620c) slash symbol.
- X2: a desktop monitor showing a burnt-orange (#c2410c) warning triangle.
- X3: a signpost pointing two ways with blank boards.
- X4: a door with a padlock.
- F1: a campus building front with a crimson flag. Size 320×240.
- F2: a spreadsheet sheet sliding into a register book.
- F3: three ID cards fanned out on lanyards.
- F4: a card reader and a phone showing a blank payment screen.
- F5: a phone showing a calendar tile and a bell, beside a bag. Phone size 280×210.

### I4b. Animated states (owner, 4 Dec 2026)
These are playful, small and short. The owner generates them in ChatGPT. Until then the code draws a stand-in.

**A1. Holiday.** Where: Attendance → Summary card, when the day is a holiday (`src/components/attendance/attendance-board.tsx`, look for "a playful holiday").
- The stand-in in code is an inline SVG, 84×84. It shows a calendar page with a crimson top and a green tick, an orange sun rising behind it, and a few confetti dots. It does one gentle bounce on load. The class is `.ct-holiday-art` in `src/ui/ct.css`.
- The real one should look the same, animated: the sun rises and turns slowly, the calendar settles with a soft bounce, and a little confetti falls once.
  - **Format:** Lottie JSON, or an animated SVG or WebP.
  - **Size:** 160×160, shown at 84px.
  - **Timing:** 2 to 3 seconds, playing once then resting on the last frame.
  - **Background:** transparent, so it sits on white.
- To swap it in: put the file at `public/art/holiday.(json|svg|webp)` and replace the inline SVG in the "a playful holiday" block. Keep the `prefers-reduced-motion` stop.

**ChatGPT prompt for A1 (paste as is):**
> Create a short, playful animation for a school and college attendance app, shown when today is a holiday. Flat, geometric, friendly style on a transparent background, 160×160 px. Scene: a single desk-calendar page with a crimson (#c8102e) top band and two dark binding rings, a bold green (#1f9d55) check mark on the page, an orange (#ff8c43) sun rising from behind the top-right corner, and 5 to 8 small confetti pieces in blue (#2bb3ff), green (#1f9d55), crimson (#c8102e) and orange (#ff8c43). Ink outlines in #1b1d1c, 2.5px. Motion (2.5 seconds, plays once, ends still): the calendar drops in with a soft bounce, the sun rises and turns a quarter turn, and the confetti falls gently and settles. No text, no people, faces or mascots, no yellow, no purple, no gradients or glow. Export as Lottie JSON (preferred), or an animated SVG or animated WebP with transparency.

### I5. Rulings
1. Icons: pending owner examples (see I1). Interim: no icon libraries, and no new glyphs beyond what a change strictly needs.
2. Illustrations are flat, geometric and objects-only, in the palette above, and appear only in empty, success, first-run and error states. We stop using people, faces, mascots and illustrations on work screens.
3. Artwork from ChatGPT is checked against this page before use (palette, crimson ≤ 4%, no text, transparent background). Icons are redrawn to the exact grid in Figma before they go into `icons.tsx`.
4. The Android study of WhatsApp, GPay, YouTube and Gmail may adjust phone tab sizes and filled states only. The style rulings above stay.

## Decisions R3: Semrush cards, colour, marks, type (Dec 2026)
These rulings replace any earlier value they contradict. Code: `src/ui/ct.css`, `src/ui/parts.tsx` (the only shared parts; `components/fees/ui.tsx`, `attendance/parts.tsx` and `admissions/ct-parts.tsx` re-export from it), `src/ui/breadcrumbs.tsx`.

**R3.1 Type: Inter only.** UI and titles use Inter (400/500/600/700, `next/font`). IBM Plex Mono is for codes only. Reddit Sans is for the wordmark only. Scale: page title 20/600; card title 16/600; body 14/400; table 13–14/400 with 12/500 grey heads; labels 12–14; hero figure 28–32/600; figure 24/600; row figure 16/600; meta 12/500. Numbers are tabular.

**R3.2 Value bold and coloured, name plain.** The name of a metric is black (`--ct-text`), regular, 14px (`.ct-mlabel`). The value is semibold and coloured by meaning:
- blue `#2357d6` when it opens a page;
- green `#1d7a46` for money in or good;
- amber `#a6620c` for due or waiting;
- burnt orange `#c2410c` for overdue or bad;
- ink only when it is neutral and not clickable;
- faint grey for zero.
Never the reverse: no bold labels with grey numbers. Crimson is never a value colour.

**R3.3 Deltas.** Arrow, sign and % at 12/600 right after the value. Green when the change is better, burnt orange when worse (`upIsGood` decides). A (?) info icon (14px, faint) goes after a label whenever the figure needs a definition, and the definition is in its tooltip.

**R3.4 Category palette** (parts of a whole, area accents; never status):
- blue `#4b6bfb`
- violet `#9b5de5`
- teal `#0e9f9f`
- sky `#38a3e5`
- slate `#7c8597`

Each hue has a soft tint (`#edf0ff`, `#f4edfd`, `#e1f5f4`, `#e5f3fc`, `#eef0f4`) and a darker ink for text on it. No yellow; gold stays for Twin only. Area accents: Fees teal, Attendance blue, Admissions violet, Students sky, Staff/Transport slate.

**R3.5 Card anatomy.**
- White card, 1px `#e3e6eb` border, **8px corners**, a whisper of shadow (`0 1px 2px` at 4%), 20px padding, 16px gaps, even heights in a row.
- Head: a 28px tinted icon tile, a 16/600 title (optional grey count after it), and a **full-width 1px rule** under it.
- A card that groups figures may use a **section tag** instead of the head: a tinted label fixed to the top-left corner, like Semrush's "SEO".
- Figures sit side by side with **thin vertical dividers** (`.ct-metrics`).
- Footer: one small solid ink **"View details" button bottom-left** (`.ct-btn-xs`). We stop using top-right "Open ›" links on cards.

**R3.6 Tables in cards.**
- 12px grey column heads over a hairline, 40px rows with dividers, hover row tint.
- First-column names in blue (`.ct-name`); numbers right-aligned and tabular (`.num`).
- Category dots matching the split bar above; inline mini bars (`MiniBar`, 72×6) in cells.

**R3.7 Small visual by kind of number:**
- score out of 100 (attendance %, collected %): half-circle **Gauge** (green from 90, burnt orange under 75);
- share of a whole: **Ring**;
- trend: **columns** (past in blue tint `#c4cffd`, today solid blue);
- parts: **Split** bar (10px, category colours, round dots);
- progress: **Track** (8px, area tone, green when done);
- discrete things: **unit squares**;
- quality: soft tinted **Badge** ("Good", "Low", "Complete").

**R3.8 Meaningful marks** (the real sign of a thing beside its data, 20–24px, 6px corners):
- Money: a **₹ chip** (`MoneyMark`). Green tint for money in or collected, neutral for billed, amber for due, burnt orange for overdue. $ or € only when the currency really is foreign. Amounts are always `en-IN` (₹2,30,011).
- Payment modes (`ModeMark`): UPI, Cash (₹), Card, Chq, Bank/NEFT/RTGS, DD, and gateways (Rzp, CF, PayU) where the data names them. They are drawn by us as short words in a tinted box; we never copy or alter official logos. If an owner's official mark is licensed later, it may replace ours at the same size, unaltered.
- Channels and sources (`ChannelMark`): WhatsApp, SMS, email, phone, walk-in, website/online, referral, app, as neutral glyphs in our icon spec, tinted by channel. A mark appears only where the data actually says the channel.
- Sign-in and Drive items: Google "G" or Microsoft marks per their guidelines, small and unaltered. Boards (CBSE, ICSE, State) are plain text badges only.

**R3.9 Breadcrumbs.**
- Desktop: `Home › Area › Page › record` above every page title, 13px. Links are grey and turn blue on hover; the current page is dark and not a link.
- They are built from the menu (`navFor` + area names). A page adds its record or view with `<Crumb items={[...]}/>`.
- Phone: one back arrow with the parent's name.

**R3.10 Panel.**
- Area title in bold dark 15/600, items 14/400, selected item a cool-grey pill in dark medium text, group labels 12/500 grey with space above.
- No duplicated name: the first item reads "Overview" or "All students" instead of repeating the area.
- An area with one page shows no panel.

**R3.11 Illustrations are product snippets** (revises I2):
- Empty states, first-run and CTA areas show **two or three tiny cards built in code** from our own parts, overlapping on a soft tinted shape: a receipt "₹12,400 Paid", a gauge "92%", an enquiries split bar, a call-back badge.
- They are decorative (`aria-hidden`) and use sample figures, never real data. Drawn object illustrations (I2) remain only where no snippet fits (offline, errors, no access).
- Start cards (`StartCard`) have an icon in a soft tinted circle, a bold 2–4 word title, one short line and a blue "Start now →".

**R3.12 Copy.** Titles are 2–4 words and labels 1–3 words. A card has at most one short helper line. No paragraph descriptions and no subtitles that restate the title.

**R3.13 Card in card.** A large summary card may be split into sub-blocks by thin vertical dividers. Each sub-block has a tinted section tag, small rows with marks, blue values and a soft badge.
