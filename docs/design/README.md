# CampusTwin design

All design decisions for the CampusTwin app live here. Change the doc first, then the code.

Not covered: the Eternity console (owner's admin console) keeps its own rules for now.
The suite-wide colours, type and spacing stay in `docs/eternity/design-system.md` and
`docs/eternity/design-tokens.css`; these docs build on them and only say what differs.

## Why two designs and two platforms

Students in a school and students in a college or university are different people:

| | School | College and university (higher-ed) |
|---|---|---|
| Student | A child (5 to 17). Guided, not in charge of their own records | An adult (17+). Manages their own registration, credits, fees, leave |
| Main user at home | Parent | The student |
| Tone | Calm, simple, safe, few choices | Self-service, denser, more control |
| Structure | Class, section, term, class teacher | Programme, semester, credits, courses, departments, campuses |

Desktop and phone are used for different jobs, so each gets its own design, not a
squeezed or stretched copy of the other:

- **Desktop**: office, principal, management, teachers entering marks. Long sessions, many records.
- **Phone**: parents, students, teachers marking attendance. Short visits, one task at a time.

## Folder layout

```
docs/design/
  README.md                  this file
  campustwin/
    README.md                shared across editions: shell, roles, page patterns
    school/
      README.md              who the users are and what that means for design
      desktop.md
      mobile.md
    higher-ed/               college and university share this
      README.md
      desktop.md
      mobile.md
  research/
    references.md            studied products and what we take from each
```

Rule of thumb: if something is the same for school and higher-ed, it goes in
`campustwin/README.md`. A school or higher-ed file only says what is different.

## Where the code goes

The code already splits by edition (`src/editions/school`, `college`, `university`;
`src/core/edition.ts` has `isHigherEd`). Design code follows the same lines:

| Kind of UI | Code location |
|---|---|
| Shared by every edition and platform | `src/components/...` |
| Only for school | `src/editions/school/ui/desktop` and `.../ui/mobile` |
| Only for college and university | `src/components/higher-ed/desktop` and `.../mobile` (shared higher-ed) |
| Only for one of college or university | `src/editions/college/ui/...` or `src/editions/university/ui/...` |

Edition folders never import each other (`scripts/arch/check-boundaries.mjs`).
Folders are created when the first screen for them is built, not before.
