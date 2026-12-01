# Eternity design system

One look for every Eternity product: CampusTwin, HR, Finance, Desk, Alumni, Placement, Operations, and Learn when it comes. A person who uses two products should feel they are in one suite. Tokens live in `docs/eternity/design-tokens.css`.

References for principles (never copied layouts): Google Workspace Admin, Zoho One, Oracle OCI, AWS console, Semrush.

## 1. Principles

1. **Work first.** Dense, calm screens made for people who use them all day. No hero banners, no decoration inside the product.
2. **One action colour.** Blue `#0b57d0` means "you can click this". Nothing else is blue.
3. **Colour means status.** Green, amber and red appear only for state (done, due, overdue). Never as decoration or category.
4. **Flat and outlined.** Cards have a 1 px line, no shadow. Shadows only on pop-ups.
5. **Show what matters once.** No repeated counts, no card titles that repeat the page title, no empty columns, no zero strips.
6. **Same words, same place.** A button, a status or a menu means the same thing in every product.

## 2. Colour

| Token | Value | Use |
|---|---|---|
| `bar` | `#0a0a0a` | Top bar only |
| `bg` | `#f6f6f7` | Page background |
| `side` | `#f3f3f4` | Side rail and panel |
| `hover` | `#e9e9eb` | Row and menu hover |
| `sel` | `#e2e2e5` | Selected menu item (plain grey, never coloured) |
| `card` | `#ffffff` | Cards, tables, forms |
| `raised` | `#f1f1f2` | Table headers, inset areas |
| `line` / `line-strong` | `#e4e4e7` / `#d4d4d8` | Borders / input borders |
| `text` / `text-2` / `muted` / `faint` | `#18181b` / `#52525b` / `#71717a` / `#a1a1aa` | Body / secondary / labels / hints |
| `link` (action) | `#0b57d0` | Links, primary buttons, focus ring, chart primary |
| `link-strong` | `#0842a0` | Primary button hover |
| `link-soft` | `#e8f0fe` | Selected chip, info note background |
| `brand` | `#c8102e` | Logo only ("Twin" red). Never a button |
| `ok` / `warn` / `bad` | `#16a34a` / `#d97706` / `#dc2626` | Status dot and status text |
| `ok-soft` / `warn-soft` / `bad-soft` | `#e8f5ec` / `#fdf3e4` / `#fdecec` | Note boxes only, never tags |

Product colour: none. Products are told apart by name and icon in the top bar, not by a colour. This keeps the family look and avoids seven competing accents.

## 3. Type

- Font: **Reddit Sans** (400, 500, 600, 700). Indian scripts fall back to Nirmala UI / Noto Sans (already in CampusTwin's stack; copy it to every product).
- Numbers in tables and KPIs: `tabular-nums`.

| Role | Size / line | Weight |
|---|---|---|
| Page title | 22 / 32 | 600 |
| Section (card) title | 16 / 24 | 600 |
| KPI figure | 24 / 32 | 600 |
| Body, table, form | 13.5 / 20 | 400 |
| Label, secondary | 13 / 18 | 400–500 |
| Hint, caption | 12 / 16 | 400 |

Sentence case everywhere. No full stop on labels, buttons or titles.

## 4. Space, shape, density

- 4 px grid. Common steps: 4, 8, 12, 16, 20, 24, 32.
- Radius: inputs and buttons 6, cards 10, chips 4.
- Card padding 20 × 14 (header), 20 × 16 (body). Table rows 40 high, compact tables 32.
- Page width: fluid, content max 1440. Side panel 232, icon rail 64.
- Shadows: none, except pop-ups and menus `0 8px 24px rgba(0,0,0,.12)`.

## 5. Layout

```
+------------------------------------------------------------------+
| BAR (black): wordmark | product name | institution switcher | bell | me |
+------+-----------+-------------------------------------------------+
| RAIL | PANEL     | Page title                       [actions]      |
| icon | grouped   | period tag                                      |
| over | text      | +---------+ +---------+ +---------+  KPIs       |
| label| links     | +---------------------------------------------+ |
|      | (sel =    | | Card title          count   Export CSV   | |
|      |  grey)    | | table / chart                              | |
+------+-----------+-------------------------------------------------+
```

- Rail: the product's main areas (icon over label). Panel: text links for the chosen area, muted group labels, sub-items indented, no guide line.
- Page header: title left, actions right, the period or session as a quiet tag (not a subtitle line).
- Body: KPIs first (only the ones that matter), then charts, then the table in a card with its count and Export CSV.
- Mobile (under 768 px): rail becomes a bottom bar of 4–5 items; panel becomes a sheet; tables scroll sideways with the first column fixed.

## 6. Components (one kit for all products)

Today each product has its own copy of the same kit (`ui.tsx`, `icons.tsx`, `shell.tsx`, `tabs.tsx`, `nav-link.tsx`, `action-form.tsx` in six apps). They are identical now and will drift. Move them into one shared package (`packages/eternity-ui`) that every app imports.

| Component | Rule |
|---|---|
| `Shell` | Bar + rail + panel as above; read-only banner (trial ended, demo) under the bar |
| `PageHeader` | Title, optional period tag, actions |
| `Section` | Card with title, optional count and actions, body |
| `Kpi` | Label, figure, optional small change text; no icons, no colours |
| `Table` | Sticky header on `raised`, row hover, right-aligned numbers, pager at the foot, empty state inside the card |
| `Status` / `Dot` | 8 px dot + text. No pills, no tinted tags |
| `Empty` | One line of what to do next, plus one button if there is an action |
| `Tabs` | Underline tabs, 13.5 px, selected = text colour + 2 px line in `text` (not blue) |
| Buttons | Primary: blue fill, white text. Secondary: white with `line-strong` border. Danger: white with red text, confirm step. One primary per area |
| Inputs | 36 high, 6 radius, `line-strong` border, blue focus ring; label above, hint below, error in red under the field; keep typed values after an error |
| `ActionForm` | Pending state on the button, result message inline under the form (not a toast) |
| Notes | Soft-tint box with dark text for info, warning, error; one sentence |
| Dialog | Only for confirm and short forms; everything else is a page |
| Bell | Count dot on the icon, list in a panel, links open in the right product |
| Sign-in | Semrush-style: logo top left, narrow left column, "Sign in", Google, Microsoft, then email and password; demo buttons grouped by role on demo sites only |

Icons: our own set (Figma file in the console rules: 20 px grid, 1.5 stroke, square caps, mitred joins). No icon library. Each product gets one product icon drawn in the same set.

## 7. Charts

- One hue `#0b57d0` for a single series; grey `#a1a1aa` for comparison or "other".
- Several series: blue first, then a validated ramp from the dataviz skill. Status colours only when the series is a status.
- Breakdowns as meter lists (label, bar, number), not pie charts.
- No 3D, no gradients, no legends when a direct label fits.

## 8. Writing

- Plain, short, sentence case. Say what happens: "Post bills to fees", not "Submit".
- No em dashes, en dashes, middle dots, curly quotes or arrow glyphs in UI text.
- Numbers in Indian format (1,23,456) and ₹ where money is shown; dates as 2 Dec 2026.
- Never "company" or "team only" on sign-in. Say "institution".
- Errors say what to do: "Pick a hostel first", not "Invalid input".

## 9. Accessibility

- Text contrast at least 4.5:1 (all text tokens above pass on white and `bg`).
- Visible focus ring on everything clickable (2 px blue, 2 px offset).
- Status never by colour alone: always dot + word.
- Targets at least 32 px (40 on touch). Reduced motion respected.

## 10. Home and ease of use (from the Camu study, eternity-plans/camu-study.md)

- **Role home:** every role lands on its own board. Teacher: today's classes, pending marks and attendance. Parent: child switcher card, attendance, fees due, notices. Office: admissions, dues, approvals waiting. Management: few KPIs, trends, exceptions.
- **Quick actions** on every home, one tap: mark attendance, pay fee, apply leave, submit homework, raise a request.
- **Switcher card** at the top for parents with several children and for multi-campus staff.
- **Search first** in the bar (people, pages, records), and a "Quick setup" checklist for a new institution until it is done.
- **Shallow menus:** 6 to 8 areas in the rail, never a flat list of 25 modules.
- **Record page:** profile on the left, quick links (attendance, fees, transcript, health) beside it, so staff stay on one screen.
- **Heads-up summary** at the top of lists (who is short on attendance, who owes fees) instead of making people run a report.
- **Reports:** filter card, then results, Print and Download; saved filters later.
- **Attendance for families:** a bar per subject with "38 of 42", tabs for subject, log, month, overall.
- **One chart palette everywhere;** never embed another company's dashboard.
- **Works on a basic phone and slow connection:** test on low-end Android and 3G before launch.

## 11. Where we are now, and the move

| Area | Now | Target |
|---|---|---|
| HR, Finance, Desk, Alumni, Placement, Ops | Already on these tokens (graphite + `#0b57d0`) | Move the six copied kits into `packages/eternity-ui` |
| CampusTwin console | On these tokens | No change |
| CampusTwin dashboard (staff, students, parents) | Older look: Fluent blue `#0F6CBD` hard-coded in about 140 files, gold accent, soft blue fills | Replace hard-coded colours with tokens; blue becomes `#0b57d0`; gold kept only for Twin (the AI) |
| Icons | Custom set in CampusTwin console; product apps each carry a copy | One shared icon file in the package |
| Fonts | Reddit Sans everywhere; CampusTwin also loads Fraunces | Fraunces only on marketing pages |

Order when building time is available (Max account): shared package first, then CampusTwin dashboard colours (mechanical, file by file, screenshot check per area), then mobile layout pass, then Learn designed on this system from day one.
