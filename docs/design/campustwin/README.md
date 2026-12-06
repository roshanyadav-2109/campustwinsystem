# CampusTwin: shared design (all editions)

Same design for school, college and university; editions change content only. Desktop and phone details are in desktop.md and mobile.md.
Primary reference: Google Workspace Admin (simple, never AWS-like). Test for every screen:
would an office clerk find this obvious without training?

## Shell and menu by role

| Role | Menu |
|---|---|
| Office, principal, management, admin | Icon strip (72 px) + tool panel (200 px), Semrush style. Panel folds with «. |
| Teacher | One short plain menu (about 6 items). No icon strip. |
| Student, parent | One short plain menu. No app switcher, nothing staff-only. |

- Icon strip areas: Home, Students, Fees, Academics, Exams, Attendance, Transport, Library,
  Hostel, Reports, Apps. Transport, Library and Hostel only if the institution uses them.
- Panel: groups under small grey titles, at most about 12 items, current page = grey pill,
  "new" tag on new tools.
- HR is not part of CampusTwin. It is Eternity HR. Staff reach it from the app switcher;
  students and parents never see HR or the app switcher.

## Page patterns

1. **Overview pages**: a row of key numbers (big number, small label, small up or down
   change), then cards two per row, each a short list (about 5 rows) with View details.
2. **Lists**: saved-view tabs above the table (All students | Fee due | Absent today | +),
   filters as one row, footer with count and Export.
3. **Records (student, staff)**: three columns. Left: who (name, class, contact, quick
   actions). Middle: what is happening (timeline of attendance, marks, leave, notices).
   Right: linked things (fees due, siblings, requests, documents).
4. **Work queues (approvals, leave)**: inbox layout. List left, item middle, details right.
5. **Empty modules**: never a blank page. What the tool does, one button to start, an
   import option, and "See a sample" that opens demo data.
6. **Tips and new features**: one thin strip at a time, always closable (×), remembered
   once closed. Locked modules show a preview and "ask your admin", never a sales pitch.

## Not allowed

Upsell buttons, more than one tip at once, decoration in work screens, panels with more
than about 12 items, duplicate "2.0" items, text cut off in narrow panels.
