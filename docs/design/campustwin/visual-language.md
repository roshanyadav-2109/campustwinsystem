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

## Cards
- White `#fff` on canvas `#f4f3ef`, **1px border `#e6e4de`, radius 12px, no shadow.** Shadow only on things that float (menus, dialogs): `--ct-shadow-pop`.
- Clickable card: hover border `#d8d5ce` plus a 120 ms background change to `#fcfbf9`. No lift.
- Padding 20px. Head row: 16px icon (ink-2) + 14px/600 title, a quiet link on the right ("Open" with a chevron). Gap 16px between cards.
- Grid: 12 columns, max width 1240px. Home uses a wide 8/4 split on top and 4/4/4 below.

## Type scale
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

## Data visualisation: which visual for which figure
| Figure | Visual |
|---|---|
| Money or count over time | 30 columns filling the card width, 4px gap, 88px tall, no axes, a hairline baseline. Past = `#d8d5ce`, today = ink. Date and value show on hover. With no data: the faded baseline plus one line saying so and the next step. |
| Change vs last period | Arrow glyph + % in green (up) or ink-2 (down). Never red for a dip. |
| Parts of a whole (pipeline, status) | One 8px split bar with 2px gaps, radius 4, plus a legend of dots and numbers under it. |
| Progress to a total | 6px track `#efede8`, fill ink (green at 100%). Label "12 of 40". |
| A few discrete things (buses, rooms ≤ 40) | Unit squares, 14px, radius 3: ink = active, `#e8e5de` = idle, amber = needs a look. |
| A lone count with no context | Just the number. No fake chart. |
Data palette (sequential ink): `#17171a`, `#5b5b63`, `#a3a3ab`, `#d8d5ce`. Status: ok `#1d7a46`, warn `#a6620c`. Crimson never encodes data.

## Motion
- Columns and bars grow from the baseline on first paint: 420 ms, `cubic-bezier(.2,.7,.2,1)`, staggered 12 ms per column. Hover and colour changes 120 ms.
- An "all clear" state gets a single green check that draws in (300 ms). Nothing loops except the loading shimmer.
- `prefers-reduced-motion`: everything is static.

## Empty and loading
- Empty: a short friendly line plus the next step ("Nothing is waiting. You're all caught up."), never a blank card.
- Loading: the outline of the real layout in warm paper (`.ct-skel`) with the same card borders and grid, so nothing jumps when data arrives.

## Decisions (rulings, carried out as written across the app)
1. **Cards: border, not shadow.** Every card is `.ct-card` (1px `#e6e4de`, 12px radius, white on canvas). Stop using Astryx `Card elevation` and any resting shadow.
2. **One figure, one visual, short labels.** Every number on an overview has a visual from the table above, or stands alone. Stop writing sentences in cards and stop rows of identical KPI boxes.
3. **Nothing hidden.** Row actions (Profile, Edit) are always visible, quiet until hovered. Stop hover-only controls and icon-only buttons without a label.
4. **Zeros and empties are calm.** Zero figures are faint grey; empty cards say so in plain words with one next step. Stop red or amber for "nothing yet", and stop blank cards.
5. **Astryx stays as the base for inputs, dialogs, menus, tooltips and tabs** (accessible behaviour we should not rebuild). Page layout, cards and data visuals are ours, in `src/ui/ct.css`. Stop pulling Astryx layout components into pages.
6. **Icons: only `console/icons.tsx`.** New glyphs are drawn to its spec. Stop importing `@/components/icons` and any library.
7. **Order of redesign (desktop):** Home → Students → Fees (collect, day end, dues) → Attendance → Admissions → Exams/marks → Transport → Settings. Each page passes the first-visit test before the next starts.
8. **Phone comes after desktop and is designed on its own:** bottom tab bar (Home, Students, Fees, Search, More), one primary action per screen, cards become full-width lists, no tables, no hover anything. Parents and students get a phone-first Home with today's answer at the top.
9. **Shell:** keep the charcoal strip and paper panel. The panel drops single-item groups (Home → "Dashboard" alone is noise); when an area has one page, the panel folds away. The top bar keeps search, bell and the app grid; the grid gets a label tooltip.
10. **Legacy colour tokens go.** Blue `#0F6CBD` links and old `ink-*`/`hair`/`panel` classes are replaced by `--ct-*` tokens as each page moves over.
