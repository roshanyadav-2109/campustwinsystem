# CampusTwin rebuild prompt (strict)

Give this file to a builder agent together with the per-page template at the end. The builder rebuilds **one page at a time**, removes the old design code on that page, and proves it with a screenshot.

Why this exists: colours and spacing were patched many times, but the old building blocks (old Card, PageHeader, Field, EmptyState, old colour names, global table rules) still sit under about 330 files. Each page keeps the old shape: title + sentence, a card, a table, a row of labelled dropdowns. Patching colours cannot fix a shape. This prompt removes the shape.

---

## 1. What the audit found (4 Dec 2026)

| Finding | Where | Size |
|---|---|---|
| Old building blocks still in use | `src/components/ui/{card,button,field,page-header,empty,status}.tsx` | 326 files import them (card 191, button 175, field 158, page-header 98, empty 82, status 17) |
| Old colour names (`text-ink-*`, `text-muted`, `border-hair`, `bg-panel`, `bg-surface`, `text-up/down/watch`) | everywhere | 337 files; `text-muted`/`text-ink-500` alone 1,254 times (this is the faded grey #6b6d6c) |
| Old blue `#0F6CBD` hard-coded | 149 files, worst: `components/tests/tests.tsx` (19), `app/dashboard/tests/page.tsx` (18), `components/forms/forms.tsx`, `components/talk/talk.tsx`, `components/dashboards/teacher-dashboard.tsx` | 149 files |
| Hand-made boxes `rounded-md border border-hair bg-surface p-4` instead of a card | 163 files, 274 places | |
| Title + explanatory sentence under it | `PageHeader description="..."` 117 times; long `hint=`/`sub=`/`line=` sentences 63; grey helper `<p>` sentences 134 | |
| Labelled dropdown filter boxes (label above each select, in a bordered box) | `components/marks/marks-scope-bar.tsx`, `components/progress/filter-bar.tsx`, `components/report/staff-report-bar.tsx`, `components/allotments/allotments-table.tsx`; `t-label` in 36 files | |
| Plain `<table>` for lists of people | 193 tables; the redesigned Students list is still a table (`components/students/roster-grid.tsx`) | |
| Teacher home is a wireframe: greeting, three big buttons, a "My class" box with a 2x2 grid of icon+word links, "Quick links", then two lists | `components/dashboards/teacher-dashboard.tsx`, `components/dashboards/parts.tsx` (`DashHeader`, `ActionButtons`, `QuickLinks`, `StatCard`, `NAV_COLOR`) | |
| Shim files that keep old names alive over the new parts | `components/fees/ui.tsx` (`Panel`, `BTN_*`), `components/attendance/parts.tsx` (`Card` forcing `more="View details"`) | |
| New `Card` itself defaults to a "View details" link | `src/ui/parts.tsx` `Card({ more = "View details" })` | every Card with `href` |
| Warm tones still in the new tokens | `src/ui/ct.css`: `--ct-warn #a6620c`, `--ct-warn-soft #fbf1e2` (cream), `--ct-gold #e0a526` | |
| Old global CSS still shaping every page | `src/app/globals.css`: `@theme` gold/ink/panel/hair/up/watch/down tokens, `t-h1…t-label`, `main table` rules, `.seg`, `.nav-progress`, unused `.reveal`, `.loader-*`, `.font-display` | |
| Old charts with old palette names | `src/components/charts.tsx` (`C.gold`, `C.ink500`, bold 600 axis text) used by 7 files: progress views, principal and management homes, `accreditation/obe-charts.tsx` | |
| Old pictures for empty pages | `EmptyState` with `public/art/*.png`, 150 uses in 87 files | |
| Teacher marks entry still fully old | `components/marks/marks-entry.tsx`: `CardHeader eyebrow`, `Button`, `BandChip`, round grey roll badges, `bg-down text-white` Absent buttons, helper sentence "Enter: next student. AB absent…" | |

---

## 2. Delete list (in this order)

Do the steps in order. A thing is deleted only when `grep` shows nothing imports it any more.

### Step A. Add the missing new parts first (one builder, one commit)
Add to `src/ui/parts.tsx` and `src/ui/ct.css` (nothing else may be built on the old layer after this):
- `Btn` (`size: 28 | 32`, `kind: "primary" | "secondary" | "quiet" | "danger"`, optional `icon`) on the `.ct-btn` classes. Replaces old `Button`.
- `BtnRow` (right-aligned row, 8px gap, primary last). 
- `FilterBar` + `Filter` (a white bar of blue words with a chevron, `.ct-filter`, opens a menu; "Year 2026-27 ⌄  VIII-A ⌄  Maths ⌄"). Replaces every labelled-select filter box.
- `Chip` (22px, 6px radius, 12/600, tones: ok, bad, neutral, link; cool colours only). Replaces `StatusPill`, `BandChip`.
- `RowBlock` (one person or item as a block: square photo/initials 40px, name 14/500, code line in mono 12, chips, figures on the right, icon actions far right; 56–64px tall; whole row clickable). Plus `RowGrid` for tiles (2–4 per row).
- `Field` for forms only: `Fld` already exists; add `Input`, `Select`, `Textarea` thin wrappers on `.ct-input`/`.ct-select`.
- In `Card`: remove the `more = "View details"` default (a card with `href` gets a link only when `more` is passed, and the link sits in the head); delete the `tag` prop and `.ct-sectag` (use `Part title`).
- In `ct.css`: set `.ct-status` and `.ct-sub` to 12px (rule 4 has no 13px); then change `--ct-warn` to a cool, non-yellow status (`#c2410c` text only, no soft fill) and delete `--ct-warn-soft`; keep `--ct-gold` for the Twin avatar only.

### Step B. Delete dead code now (nothing uses it)
| Delete | Where |
|---|---|
| `StartCard` | `src/ui/parts.tsx` (0 uses) |
| `.ct-tile` | `src/ui/ct.css` (0 uses) |
| `MoneyMark`, `ModeMark`, `ChannelMark` stubs that draw nothing | `src/ui/parts.tsx`; remove their call sites in the same change |
| `.reveal`, `@keyframes reveal`, `.loader-float`, `.loader-dot`, `.font-display` | `src/app/globals.css` (no component uses them) and the `--font-display` font in `src/app/layout.tsx` |
| `.t-register` rules | `src/app/globals.css` (1 use; switch that table to `ct-table`) |

### Step C. Migrate page by page (Section 5 order). On each page replace:
| Old | New |
|---|---|
| `PageHeader` (`components/ui/page-header`) | `PageHead` from `@/ui/parts`, no `description` |
| `Card`, `CardHeader`, `CardBody` (`components/ui/card`) | `Card` (+ `Parts`/`Part`) from `@/ui/parts` |
| `Button` (`components/ui/button`) | `Btn` / `BtnRow` |
| `Field`, `Label`, `Input`, `Select`, `Textarea` (`components/ui/field`) | Filters: `FilterBar`/`Filter`. Forms: `Fld` + `Input`/`Select`/`Textarea` from `@/ui/parts` |
| `EmptyState`, `Illustration` (`components/ui/empty`) | `Empty` from `@/ui/parts` (or `Clear` when "all done") |
| `StatusPill`, `BandChip`, `DeltaBadge`, `TrendArrow` (`components/ui/status`) | `Chip`, `Delta` |
| `DashHeader`, `ActionButtons`, `QuickLinks`, `StatCard`, `NAV_COLOR` (`components/dashboards/parts.tsx`) | `PageHead`, `BtnRow`, `Metric`, nothing (Quick links go; the menu already has them) |
| `Panel`, `BTN`, `BTN_PRIMARY`, `BTN_SM`, `BTN_QUIET`, `INPUT`, `SELECT`, `INK` (`components/fees/ui.tsx`) | `Card`, `Btn`, `Input`, `Select`, `CAT` from `@/ui/parts` |
| `Card`, `Empty` re-exports (`components/attendance/parts.tsx`) | import straight from `@/ui/parts` |
| `KVLineChart`, `KVBarChart`, `KVGroupedBarChart`, `C`, `SERIES` (`components/charts.tsx`) | `.ct-cols` columns, `Split`, `Track`, `Gauge`, or a new `src/ui/chart.tsx` using `CAT`, 12/400 grey axis, no grid |
| `text-ink-900`, `text-ink-700` | `text-[var(--ct-text)]` |
| `text-ink-500`, `text-muted` | `text-[var(--ct-muted)]` (and ask: does this text need to exist?) |
| `border-hair`, `divide-hair` | `border-[var(--ct-line)]` |
| `bg-panel`, `bg-surface`, `bg-paper` | `bg-[var(--ct-paper)]` / `bg-white` |
| `text-up`, `text-down`, `text-watch`, `bg-*-soft` | `.ct-ok` / `.ct-bad` / `Chip` |
| `#0F6CBD` / `#0f6cbd` | `var(--ct-link)` |
| `rounded-md border border-hair bg-surface p-4` boxes | `Card` |
| `t-h1`, `t-h2`, `t-h3`, `t-label`, `t-display`, `t-body` | `ct-h1`, `Card title`, `Part title`, `ct-label`, `Metric` |
| `<table>` with plain classes | `ct-table`, or `RowBlock` list (see rule 8) |

### Step D. Delete the old layer (only when the grep for each is 0)
1. `src/components/ui/status.tsx`, `empty.tsx`, `page-header.tsx` (smallest first).
2. `src/components/fees/ui.tsx`, `src/components/attendance/parts.tsx`, `src/components/dashboards/parts.tsx`.
3. `src/components/ui/button.tsx`, `field.tsx`, `card.tsx`.
4. `src/components/charts.tsx`.
5. `public/art/*.png` except the ones `app/dashboard/error.tsx` and `app/not-found.tsx` still show (move those two to `Empty` too, then delete all).
6. In `src/app/globals.css` delete: the `@theme` colours `gold-*`, `ink-*`, `muted`, `paper`, `surface`, `panel`, `hair`, `up*`, `watch*`, `down*`, `--shadow-card`, `--radius-xs`; the `.t-*` helpers; all `main table …` rules (both the base block and the phone block); `.seg` (use `.ct-seg`); `.nav-progress` (use `.ct-progress`). Keep: `@import "tailwindcss"`, the `cx-*` console tokens (console has its own design), `html { font-size: 16px }`, focus ring (point it at `#2a5ee0`), reduced motion, print, the phone-bar sticky rule. Change `* { border-color }` to `#eceeed`.

Check command for each step (must print nothing):
`grep -rlE 'components/ui/(card|button|field|page-header|empty|status)"' src`

---

## 3. Hard rules (each one is checkable)

**Skeleton (Semrush report shape)**
1. Every page, top to bottom: (a) `FilterBar` if the page has filters, (b) title row `PageHead`: title left, `BtnRow` right, (c) one full-width summary card (figures split by thin vertical rules, `Parts`), (d) content cards side by side on a 12-column grid, (e) inside a card, sub-blocks with `Part`, not cards inside cards with borders.
2. Content width: max 1240px. A card is only as wide as its content needs. If content fills only the left half of a full-width card, cut the card and put another card beside it (e.g. 8 + 4, 6 + 6, 4 + 4 + 4).
3. No card with one line of text in it. No card that only holds buttons.

**Type (Inter everywhere; codes in IBM Plex Mono)**

4. Exactly these sizes, nothing in between:

| Level | Size / weight |
|---|---|
| Page title | 20 / 600 |
| Card title | 16 / 700 |
| Part title, tabs | 16 / 500 (active tab 700 + blue underline) |
| Hero figure | 32 / 700 |
| Figure | 24 / 700 |
| Row figure | 16 / 600 |
| Name in a row | 14 / 500 |
| Body, buttons, inputs | 14 / 400 (buttons 500) |
| Table head, meta, chips, legends | 12 / 400 (chips 600) |
| Codes (admission no, receipt no, roll) | 12 / 400 mono |

   No uppercase, no letter-spacing, no 11px or 13px text, no `font-normal` 36px "big labels".

**Spacing**

5. Page padding 20px top, 32px sides. 16px between cards. Card head 44px tall, 8px 20px padding. Card body 20px. Part 20px. Row block 12px 20px. Inside a row 12px gaps. Label to control 6px. Filter bar to title 16px. Title to first card 16px.

**Words**

6. Labels 1–3 words. Titles 2–4 words. No sentence that explains the page, the card, or how to use it. No `description` on `PageHead`. At most one short line (8 words max) in an empty state. Tooltips (`Info`) hold explanations.
7. Numbers as short forms: `36/39`, `92%`, `₹2.3L`, `3d` (3 days), `VIII-A`, `Roll 12` → `12` in mono in its column. Never "36 of 39 students are present today".

**Visual instead of text**

8. Use a visual whenever text describes a number or a state:
   - part of a total → `Track` or `Ring` with `36/39`
   - share split → `Split` bar + dot legend
   - over time → `.ct-cols` columns
   - status of many people/days → `.ct-units` squares
   - yes/no fact about a person (photo missing, phone missing, fee due, on leave) → a `Chip`, never a sentence
   - quality of a score → `Chip` ("A1", "Low"), never coloured prose

**Lists**

9. **People are row blocks, not table rows.** Students, staff, guardians, applicants, payers: `RowBlock` (photo, name, mono code, chips, figures, icon actions). Use `RowGrid` tiles when the only job is to tap people (attendance).
10. **Tables only for numbers across many columns** (fee ledger, marks across exams, reports). `ct-table`: 12/400 head, 44px rows, faint rules, numbers right-aligned and tabular, no zebra, no cell borders.

**Buttons**

11. Heights 32px (page and card head) or 28px (inside rows). 6px radius. 8px gap. One dark primary per view, on the right end of its row. Order left to right: quiet → secondary → primary. Buttons in a row line up on one baseline; never stack a lone button under content.
12. No lone "View details" / "Open" button at the foot of a card. A card that opens a page has its link in the head, right side, only if the card title is not already a link.
13. Row actions are 28px icon buttons with `aria-label` and a tooltip, at the right end of the row.

**Empty states**

14. `Empty` with a 2–4 word title, at most one 8-word line, and one button. No PNG art. "All done" uses `Clear`. Never a full card for "nothing here" when a one-line note inside the card is enough.

**Icons**

15. No icon tiles (tinted circles or squares holding an icon) anywhere in cards, heads or links. No emoji. Icons only in the rail, in icon buttons, and in the primary button. Only `src/components/console/icons.tsx`.

**Colour**

16. Page `#f4f5f5`; cards white, 8px radius, hairline shadow, no border. Text `#1b1d1c` or `#5f6261` only, nothing lighter for words (`--ct-faint` only for the dash in an empty cell). Links and clickable figures `#2a5ee0`. Charts `#6366e8`, `#33d6a6`, `#c084f5`, `#38a3e5`. Good `#08916a`, bad `#c2410c`. Primary button `#202321`.
17. No yellow, amber, gold, cream, beige or orange fills. No `amber-*`, `yellow-*`, `orange-*` classes, no `#fff…`/`#fef…`/`#fdf…` warm whites, no `--ct-warn-soft`. Gold exists only in the Twin avatar.
18. No hard-coded hex in pages. Use `var(--ct-*)` or a part. `#0F6CBD` is banned.

---

## 4. Done means (every page)

The builder pastes this list in the final reply with a tick or a reason for each line.

- [ ] `grep -nE 'components/ui/(card|button|field|page-header|empty|status)"|dashboards/parts"|fees/ui"|attendance/parts"|components/charts"' <files>` prints nothing.
- [ ] `grep -nE 'text-ink-|text-muted|border-hair|bg-panel|bg-surface|t-label|t-h[123]|#0F6CBD|#0f6cbd|uppercase|tracking-wide|amber-|yellow-|orange-' <files>` prints nothing.
- [ ] No `description=` on `PageHead`; no sentence over 8 words anywhere on the page (check every string).
- [ ] Skeleton follows rule 1; no full-width card with content only on the left (rule 2).
- [ ] People shown as `RowBlock`/`RowGrid`, not a `<table>` (rule 9).
- [ ] Every button row: 28/32px, 8px gap, primary at the right (rule 11). No "View details" at a card foot.
- [ ] Every empty state uses `Empty`/`Clear`, no PNG.
- [ ] Phone width (390px) still works: nothing cut off, no sideways page scroll.
- [ ] `npx eslint <touched files>` is clean. (Do not run a full build or `tsc` on the whole repo; the laptop is low on memory.)
- [ ] Screenshot at **1440x900** with real demo data (`scripts/demo-*.mjs` logins) of the page full state and the empty state. Compare against rules 1–18 line by line, fix, take the screenshot again, and attach the final one.
- [ ] Nothing else changed: no data, queries, actions or permissions touched. Same features before and after.

---

## 5. Rebuild order and what each page becomes

Highest traffic first. One page per builder run.

1. **Teacher: mark attendance** (`app/dashboard/attendance/page.tsx`, `components/attendance/attendance-board.tsx`). Already on new parts but a 40-row single column. Becomes: `FilterBar` (date ⌄, section ⌄) → title row with `BtnRow` (All present, Holiday, Save on the right) → summary strip (`36/39` hero, `Split` bar, absent count). Students as a `RowGrid` of tiles, 4–6 per row: square photo, roll in mono, first name; tap flips to absent (dark tile with white text). On-leave tiles show a `Chip` "Leave". Right column (4 of 12): "Below 75%" as `RowBlock`s with a `Ring`. Remove the help sentences ("Everyone starts present…", "Showing …, not today").
2. **Teacher: marks entry** (`app/dashboard/marks/page.tsx`, `components/marks/marks-entry.tsx`, `marks-grid.tsx`, `marks-scope-bar.tsx`). Becomes: `FilterBar` (year, section, subject, exam) replacing the labelled-select box; title row "Marks · Unit test 2" with `Chip` Draft/Released and `BtnRow` (Send for approval / Release on the right). Summary strip: entered `28/39` `Track`, class average, highest, lowest, band `Split`. Rows: `RowBlock` with roll mono, photo, name, band `Chip`, a 72px right-aligned number box, AB/EX as 28px toggle chips. Sticky save bar: status left, Save on the right. Delete the "Enter: next student…" sentence (put it in an `Info` tooltip).
3. **Office: students** (`app/dashboard/students/page.tsx`, `components/students/roster-grid.tsx`). Becomes: `FilterBar` (year, class, section, status) + search; title "Students 1,799" with Add / Import on the right. Summary strip: count, photos `Ring`, phones missing, new this month. List as `RowBlock`s: 40px square photo, name 14/500, admission no in mono under it, roll, class, chips only for problems (No photo, No phone, Fee due), guardian phone, icon actions (edit, ID card, more). No table.
4. **Office: fees collect** (`components/fees/fees-office.tsx`, `fees-plan.tsx`, `fees/shared.tsx`). Becomes: big search for student by name/admission no at the top; picked student as one `RowBlock` header (photo, name, class, mono admission no, due `Chip`). Left 8 cols: dues as a `ct-table` (head, period, amount, paid, due, right-aligned). Right 4 cols: Collect card with amount, mode as `ct-seg` (Cash | UPI | Card | Bank), Collect primary at the bottom right. Today's receipts below as `RowBlock`s with mono receipt no. Drop `fees/ui.tsx` names.
5. **Teacher home** (`components/dashboards/teacher-dashboard.tsx`, `home-panels.tsx`, `dashboards/parts.tsx`). Becomes the office-home skeleton (`components/dashboards/office-home.tsx` is the model): title row "Home" with Mark attendance / Enter marks on the right. Summary strip: today's class `36/39` (`Ring`), marks pending (count), homework to check, below-75% count. Cards side by side: My day timetable (8) with periods as small blocks; Class at a glance (4) with `Split`. Sections I teach as `RowGrid` tiles (section name big, subjects as chips). Delete greeting banner, 2x2 icon-link grid, Quick links, `NAV_COLOR`.
6. **Student and parent home** (`components/dashboards/student-dashboard.tsx`, `guardian-home.tsx`, `guardian-dashboard.tsx`). Becomes: child switcher as `ct-tabs` (parent); summary strip: attendance `Gauge` %, fee due ₹ (blue, opens Fees), homework due count, last result band `Chip`. Then: last 30 days as `.ct-units` squares (8) + next events list (4); homework as `RowBlock`s with subject, due `3d`, done tick. No sentences, no `TrendArrow`.
7. **Student profile** (`app/dashboard/students/[id]/page.tsx`, `student-status-panel.tsx`, `certificates-panel.tsx`): header `RowBlock` large (64px photo, name, chips) → `ct-tabs` → `Parts` summary (attendance, fees, marks) → details as two-column label/value lists (12 grey label, 14 value).
8. **Homework** (`app/dashboard/homework/page.tsx`, `components/homework/*`): `FilterBar`, homework as `RowBlock`s (subject chip, title, due `2d`, submitted `24/39` `Track`), submission roster as `RowGrid` tiles (photo + tick/late chip).
9. **Progress** (`app/dashboard/progress/page.tsx`, `components/progress/*`, `filter-bar.tsx`): `FilterBar`, summary strip, charts on `CAT` via the new chart part, students as `RowBlock`s with a band chip and a mini trend.
10. **Reports** (`app/dashboard/reports/page.tsx`, `components/report/*`): `FilterBar`, one summary strip, report cards side by side; tables only for the numeric sheets.
11. **Admissions** (`components/admissions/*`): applicants as `RowBlock`s with stage `Chip`, pipeline `Split` in the summary.
12. **Principal and management homes** (`principal-dashboard.tsx`, `management-dashboard.tsx`): office-home skeleton; replace `charts.tsx`.
13. **Settings** (`app/dashboard/settings/*`, `components/settings/*`, 62 files): left list of sections is the panel; each settings page is one or two cards of `Fld` rows (label left 200px, control right on desktop), one Save at the card's bottom right. No intro sentences ("Finish these before anyone starts…").
14. Then: exams and exam cell, transport, library, courses, manage (staff), accreditation, graduation, promotion, the rest by area size (see counts in Section 1).

---

## 6. Per-page prompt (copy, fill in, paste)

```
Rebuild this CampusTwin page: <PAGE ROUTE, e.g. /dashboard/marks>
Files: <page.tsx and its components>
Brief: <paste the paragraph for this page from Section 5 of docs/design/campustwin/rebuild-prompt.md>

Read first: AGENTS.md (this Next.js has breaking changes), docs/design/campustwin/rebuild-prompt.md
(all of it), src/ui/parts.tsx, src/ui/ct.css, and src/components/dashboards/office-home.tsx as the model page.

Strict:
- Remove the old design from these files completely. Do not restyle old parts; replace them using the
  table in Section 2 Step C. No imports from components/ui/{card,button,field,page-header,empty,status},
  dashboards/parts, fees/ui, attendance/parts, components/charts.
- Follow Hard rules 1-18 exactly. If a rule seems wrong for this page, stop and ask; do not bend it.
- Keep every feature, query, action and permission as it is. Only the look and layout change.
- If a part you need is missing from src/ui/parts.tsx, add it there (small, reusable), not in the page.
- English labels only. No new sample data.
- Do not run a full build or tsc on the whole repo. Lint only the files you touched.
- Do not commit unless I say so.

Finish with: the "Done means" checklist from Section 4 with a tick or reason per line, the final
1440x900 screenshot, and the list of files changed.
```
