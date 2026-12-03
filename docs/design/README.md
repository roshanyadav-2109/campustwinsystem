# CampusTwin design

All design decisions for the CampusTwin app live here. Change the doc first, then the code.

Not covered: the Eternity console keeps its own rules for now. Suite-wide colours, type
and spacing stay in `docs/eternity/design-system.md` and `docs/eternity/design-tokens.css`.

## One design, two platforms

- **Same design for school, college and university.** Editions change content only
  (words, menu items, modules), never the look or layout.
- **Desktop and phone are designed separately**, because they are used for different
  jobs. Neither is a squeezed or stretched copy of the other.

## Folder layout

```
docs/design/
  README.md              this file
  campustwin/
    README.md            shell, menu by role, page patterns (both platforms)
    users.md             who uses CampusTwin and content rules by edition
    desktop.md           desktop screens
    mobile.md            phone screens
  research/
    references.md        studied products and what we take from each
```

## Where the code goes

| Kind of UI | Code location |
|---|---|
| Shared by both platforms | `src/components/...` |
| Desktop only | `src/components/desktop/...` |
| Phone only | `src/components/mobile/...` |
| Edition content (words, routes) | `src/editions/<edition>/` — no layout code |

Folders are created when the first screen for them is built.
