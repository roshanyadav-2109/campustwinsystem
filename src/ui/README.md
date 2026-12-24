# The dashboard's shared pieces

Approved design, 24 Dec 2026. The look is in `kit.css` and applies only inside `<main>` of the dashboard shell, on screen. The old look still serves the console, public pages and paper. Do not style around a piece on a page: use these, and drop hard-coded colours, borders and shadows you find.

**How a page is built.** `PageHead` (title, one red button at most) > `FilterBar` > `FactsRow` (what every row shares) or `InsightRow` (four at most) > the table or sections. The page is white. A section (`Card`) is light grey without a border. What sits in it (fields, buttons, blocks) turns white by itself. Nothing goes deeper than a white block in a grey section. No line of explanation under a title.

**Colour.** Red is the main step and problems only. Green is a tick or a rise, never words. Sky is "chosen". Blue is graphs. Words are black. Links are black and underlined.

## From `@/ui/parts` (the same ideas exist as `@/components/ui/*`; both look alike, keep what the page has)

| Piece | Props | Use |
|---|---|---|
| `PageHead` / `PageHeader` | `title`, `back={{href,label}}`, actions as children / `actions` | One per page. `back` is a round arrow; only when a record was opened from a list. `sub` / `description` text is not shown |
| `Card` (+ `CardHeader`, `CardBody`) | `title`, `right`, `href` | A grey section. One that holds only a table has no grey |
| `Btn` / `Button` | `kind="primary\|secondary\|quiet\|danger"` / `variant="primary\|subtle\|ghost\|danger"`, `icon`, `size` | One primary per page. Delete: `danger` with a `trash` icon, then `ConfirmDialog` |
| `IconBtn` | `icon`, `label` | An action whose icon everybody knows. `label` is read aloud |
| `Fld` / `Field`, `Input`, `Select`, `Textarea` | `label`, `hint`, `error` | `error` says what to do. Put `aria-invalid` on the control |
| `FilterBar`, `Filter`, `FilterDate` | `clear` (href or function), `right`; `label`, `changed`, `options` or `items` | Pass `clear` and `changed` only while a filter is off its normal choice |
| `Tabs`, `Choice` | `items: {href,label,active}[]` | Sections of a page; two or three views of the same thing |
| `Chip`, `Badge`, `StatusPill` | `tone="ok\|bad\|neutral"` / `status` | A state: tick, red mark or the plain word. Not decoration |
| `Note` | `ok` | The answer after saving |
| `RowBlock`, `RowGrid`, `Face`, `Kv` | | People where a table is too much |
| `Metric`, `Delta`, `Track`, `MiniBar` | | One figure, its change, a share |
| `AreaTrend`, `Columns`, `BarList`, `Donut`, `StackBar` | | Graphs. Leave `color` out. `AreaTrend limit={75}` draws the minimum across it (`says` for other words). `Donut` draws a figure and one bar |
| `Empty` / `EmptyState`, `Clear` | `title`, `line`, `action`, `art` | Nothing here yet; all done |

## From `@/ui/kit`

| Piece | Props | Use |
|---|---|---|
| `FactsRow` | `facts={[["Class","8-A"], ...]}` | The shared facts between title and table. Empty values drop out |
| `FactsTable` | `facts` | The same as a two-column table, for a panel |
| `InsightRow` > `Insight` | `title`, `figure`, `bad`, `change={{by,up,better}}`, `word`, `href`, children = a small graph | Only figures the page really has |
| `Change`, `Bar` | `by, up, better`; `pct, mark, bad, label` | A change; a share with a line at the minimum |
| `Switch` | `checked`, `label`, `onChange` (may return a promise, `false` or `{ok:false,error}`), `askOff` | On or off, saved at once. It shows saving, goes back and says so if it failed |
| `Checkbox`, `Radio` | `label`, `help`, `some`, input props | A bare `<input type="checkbox">` gets the same look |
| `Choices` | `label`, `options`, `value`, `onChange(values)`, `many` | Up to five choices, all in view |
| `StateButton` | `state="ready\|working\|done\|failed"`, `ready`, `working`, `done` | A main step that shows its progress |
| `ConfirmDialog` | `open`, `title`, `confirm`, `keep`, `onConfirm`, `onClose`, `busy`, `error` | Before a delete or anything others will notice. `confirm` names it: "Delete 3 notices" |
| `SidePanel` | `open`, `title`, `onClose`, `foot` | Details of a row. Keep one panel and change its content; the table stays usable |
| `OpenButton`, `BackButton` | `label`, `href` or `onClick`, `open`; `href, label` | The round arrow that ends a row. Label it "Details, Asha Rao" |
| `AttendanceMark`, `Sign` | `status="present\|absent\|leave"`, `word` | Tick, cross, calendar |
| `MarkCell` | `label`, `problem`, `changed`, `hint`, input props | One mark to type, in `<td className="kc-mkc">` |
| `FileIcon`, `FileName` | `name` (or a link), `kind`, `big` | A file's real icon |
| `Icon` | `name`, `size` | Hugeicons. Takes the old console names too |

## Tables

A plain `<table className="w-full">` (or `ct-table`) gets the approved look from 1024px up: grey heading, lighter first column, column lines, rows 48 high. A row's name can be `<th scope="row">`.

- Classes on cells: `kc-ckc` tick box, `kc-mkc` mark, `kc-go` the round arrow at the end. `<tr data-row>` for a row that opens. `kc-dense` on a table for small grids. `kc-stick` for a long table whose heading stays in view (not inside a sideways scroller).
- Wrap a wide table in `overflow-x-auto`, or put it straight in a `Card`: it scrolls inside itself.
- Keep out: `kc-plain` on the table or around it, `border-collapse`, or `.print-area` (sheets that get printed).
- Bar that keeps Save in view: `<div className="kc-save"><p>3 changes not saved</p>...</div>`.

## File icons

The institution's sign-in decides the family (Settings, Sign-in): Google allowed, alone or with Microsoft, gives Google's icons; Microsoft only gives Microsoft's; email only gives our own. The dashboard layout sets it once: `<FileFamilyProvider family={await fileFamily(session.school.slug)}>`, with `fileFamily` from `@/ui/file-family`. Until then everybody sees our own. Files and terms: `public/icons/files/SOURCES.md`.
