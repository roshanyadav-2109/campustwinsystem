# CampusTwin content area: background and section style (16 Dec 2026)

Owner's request: the content background looks yellowish. Try white. Keep the black top bar, the icon rail and
the side panel exactly as they are. Change only the content area.

## What was wrong

- The content background is `#f4f5f5`. It is set by hand in `src/ui/ct.css` ("page background: a slight grey
  like Semrush", 5 Dec), on `.ct-frame-col` and `.ct-frame-main` on desktop and on `main` on phones. The tokens
  `--ct-canvas` and `--ct-page` say white, but that later rule wins, so the tokens don't decide the colour.
- Every neutral grey in ct.css comes from Semrush's palette, which is tinted green (`rgba(0,21,16,…)` on white):
  page `#f4f5f5`, card edges `#e3e5e4`, rules `#eceeed`, control borders `#d6d9d8`, text `#1b1d1c`.
  In these greys blue is never higher than green.
- Next to pure-white cards and our blue links, a grey with no blue lift looks warm. On a laptop with a warm screen
  (for example Windows Night light) it looks khaki or yellowish. The yellow comes from the tint of the whole
  grey ramp, not from one colour.
- `globals.css` (`--color-cx-bg`, `--color-panel`) is not the cause. `--color-panel` is the same `#f4f5f5`, but
  only older pages use it, for small inner fills.

## Options compared

| | Look | For | Against |
|---|---|---|---|
| **(a) Current** `#f4f5f5` + `#e3e5e4` edges | Semrush grey | Cards stand out without effort | Green-tinted, reads yellowish; dull next to the black bar |
| **(b) White** + thin cool edge on every box | YouTube Studio / Google Admin | Cleanest, brightest page; matches the owner's own rule "white page + bordered boxes"; most contrast with the black bar | White-on-white needs every section boxed with an edge; a page with one long box can feel bare |
| **(c) Light grey** `#f5f6f8` + white cards | Google Cloud / Admin lists | Boxes stand out even without edges; easier on the eye on long pages | One more surface colour; next to the grey side panel the page has no clear edge of its own |

**Recommendation: (b) White.** It is what the owner asked for. It also matches the owner's standing rules
(white page, bordered boxes, no shadows, no separators) and the main reference, Google Admin console. Every
section is already a bordered box (`Card` / `.ct-card`), so white-on-white stays readable.

The real fix in both new options is the same: **cool greys instead of green ones** for everything in the content
area. The grey side panel next to a white page also gives a clear edge between navigation and content, without
changing the side panel. (c) is the fallback if white feels too bright on long tables.

## The switch (temporary)

- **Where:** desktop: click your picture at the bottom of the black icon rail (staff and students). The profile
  card shows **Page background: White | Light grey | Current**. Phones: open the menu (☰); the switch sits above
  your name.
- **How it works:** the choice is saved in this browser (`localStorage` key `ct-bg`) and put on
  `<html data-ct-bg>`. A small script in `<head>` (`src/app/layout.tsx`, `BG_SCRIPT` in `src/lib/bg-mode.ts`)
  applies it before the first paint, so there is no flash. The default is **White**.
- **After the owner picks:** make the picked rules unconditional, then delete `src/components/bg-switch.tsx`,
  `src/lib/bg-mode.ts`, the head script and `data-ct-bg` in `src/app/layout.tsx`, the two `<BgSwitch>` lines in
  `src/components/app-shell.tsx`, and the unused mode's rules in `src/ui/ct-bg.css`. If **Current** wins, delete
  `ct-bg.css` too.

## What changed (White and Light grey only; Current is byte-for-byte as before)

All in the new `src/ui/ct-bg.css`, loaded after ct.css and scoped to `.ct-frame-col` / `.ct-frame-main`.
The bar, the rail and the side panel are untouched. Every shared part gets it at once: `Card`/`.ct-card`, the
old `components/ui/card`, `PageHead`/`PageHeader`, tables, figures, `Empty`, chips, filters, charts.

- **Background:** white (`#fff`), or light grey `#f5f6f8`, on desktop and phones.
- **Cool grey ramp** (Google console greys) replaces Semrush's green one inside the content: text `#1f1f1f`,
  muted `#5f6368`, faint `#9aa0a6`, rules `#e8eaed`, control borders `#dadce0`, fills `#f1f3f4`, row hover
  `#f8f9fa`. The old `globals.css` tokens are remapped the same way (`--color-hair`, `--color-panel`,
  `--color-ink-*`, `--color-muted`, `--color-gold-100/300`), so older pages follow too.
- **Section boxes:** a cool 1px edge (`#e1e3e6` on white, `#e3e5e8` on light grey), no shadow. A box that opens a
  page darkens its edge on hover instead of lifting (no glow). Quick tiles, "next" tiles and the timetable strip
  get the same edge. Hand-written `border-[#e3e5e4]` boxes and `bg-[#f4f5f5]` selected chips on older pages are
  mapped to the new greys.
- **Page title:** 20px space under the title row instead of 16px, so the first row of boxes doesn't crowd it.
- **Tables:** column names in grey 12/500 (Google Admin), so the figures carry the weight. Rules and row hover
  use the cool greys.
- **Small parts:** chart grid lines, progress tracks, rings, unit squares, secondary buttons, neutral chips,
  notices and blank faces were drawn in the green greys. They now use the cool ones.
- **Empty states:** a little more room above and below.

Not changed: the black top bar, the icon rail, the side panel (still `#f4f5f5`), chart colours, the crimson brand
and all layouts.

## Reference app ("divasya")

`D:\Users\singh\Downloads\divasya` holds no design to study. `.next` has only the framework's own 404 segment: no
CSS, no HTML pages, no `static` folder. `node_modules` lists Tailwind 4, lucide, iconify and Supabase. Nothing
was taken from it. These refinements come from the owner's rules (white page + bordered boxes, nothing beside
titles, no separators, no gradients or glows) and Google Admin console. To use it as a reference, copy over its
`.next/static` folder and the `.next/server/app` pages, or its source.

## Pages checked by reading the code

These pages draw their sections with `Card` / `.ct-card` (or the old `components/ui/card`) and titles with
`PageHead` / `PageHeader`: office/head home (`office-home.tsx`, `principal-dashboard.tsx`), teacher home
(`teacher-dashboard.tsx`), student home (`student-dashboard.tsx`, `student-home-views.tsx`), attendance, marks,
results, fees and the students list. So they all get the white page and cool edges. None of them has a white box
without an edge that relied on the grey page to show (checked by search), so nothing disappears on white.
