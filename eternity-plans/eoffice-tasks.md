# Eternity Desk: E-office file movement (#10) and Task management (#11)

Owner asked 7 Dec 2026 (build-later.md items 10 and 11). Both live inside Eternity Desk (apps/desk), standalone: no CampusTwin needed.
Comparison is from public product knowledge, not from a live trial; features marked "as we understand" should be re-checked before any sales claim.

## Competitor comparison

### NIC e-Office (eFile), India
- Government of India's file-and-noting system, run by NIC for ministries and many state governments.
- A file has a number built from the section/year, a subject, category and a confidentiality grade; "receipts" (letters) and "files" are separate.
- Noting sheet (green notes) with the officer's name, designation and date on every note; drafts and correspondence sit in a separate part.
- Movement: send to a person or a post (designation), with the file following the post when the officer changes.
- Digital signature (DSC) and eSign on notes and drafts; this is what makes it legally usable inside government.
- Inbox, sent, pending, "in my section" views; tracking of where a file is; dak (inward post) registration.
- Weak points: needs a NIC or state deployment, heavy to set up, no self-serve for a private college, desktop-first, poor reporting for a registrar.
- What we copy: positions that outlive the person, signed append-only noting, full movement trail, confidential grade.
- What we leave out: DSC signing, drafting and dak registration, Hindi/regional UI (labels are English for now).

### Cyborg ERP file management (ranked MISS in cyborg-study.md)
- File tracking module in the Cyborg campus ERP: create file, send to another user, remarks, status. Large universities only.
- As we understand, no configurable days-held alerts and no per-desk average time report.
- Ours: the same basics plus a pending-days limit per organisation, overdue view and desk-wise time report with CSV.

### Zoho Desk / Zoho Projects
- Desk: tickets with assignment, approvals on a ticket, SLA. No notion of an office file with noting and a movement trail.
- Projects: tasks with owners, due dates, subtasks (checklists), comments, recurring tasks, a board view, task dependencies, time logs, Gantt.
- Ours takes the useful 80 percent for office work (checklist, comments, recurrence, board) and leaves out dependencies, Gantt and time logs.

### Asana / Trello
- Task and board tools: tasks with assignees, due dates, checklists/subtasks, comments, recurring tasks (Asana), boards with drag between columns.
- Strong at collaboration, weak at accountability: nothing like a formal file, and "done on time" reports are paid-tier add-ons.
- Ours: the status columns are fixed (to do, in progress, blocked, done), no custom fields, but a done-on-time report is included.

### Freshservice approvals
- Approval chains on tickets (single, all, any-of), approver reminders, approval status on the ticket.
- Approvals are a step inside a service request; there is no officer-to-officer file with notes.
- Ours: approval/reject/return are decisions recorded on each hop of a file, with remarks, visible in the trail.

## Gap table

| Capability | NIC eFile | Cyborg | Zoho | Asana/Trello | Freshservice | Ours |
|---|---|---|---|---|---|---|
| File number per org with prefix and year | yes | yes | no | no | no | yes |
| Signed append-only noting | yes | partial | no | no | no | yes |
| Send to a post (goes to whoever holds it when sent) | yes | no | no | no | no | yes |
| Action required on each send | yes | partial | no | no | approval only | yes |
| Confidential files, trail-only | yes | partial | no | no | no | yes |
| Days-held SLA and overdue report | partial | no | partial | no | partial | yes |
| Digital signature | yes | no | no | no | no | no (out) |
| Tasks with checklist, comments, recurrence | no | partial | yes | yes | partial | yes |
| Task linked to a file or request | no | no | partial | no | partial | yes |
| Done-on-time report | no | no | partial | paid | no | yes |

## Scope

### #10 E-office file movement (migration 0848, test scripts/test-0848.sql)
- Tables (desk.*): eo_setting (file prefix, overdue days), eo_counter (number per org per year), eo_position (named posts with a current holder), eo_file, eo_note (append-only), eo_link (correspondence as links, append-only), eo_move (movement trail).
- File number `PREFIX/YEAR/0001`, per organisation and calendar year (India time).
- Roles: owner, desk admin, team lead and agent create files, note, forward and close; viewers read non-confidential files; desk admins set positions and the overdue limit, and may reopen or archive.
- Confidential files: visible only to people in the trail (creator, anyone it was sent to or from) and desk admins; reads by a desk admin who is not in the trail are written to the access log.
- Posts: a file sent to a post goes to the person holding it at that moment; when the holder changes, files already with the old holder stay with them (a desk admin or the holder forwards them). Owner decision: should files follow the post automatically?
- Movement: only the person who holds a file can note, forward, return, decide or close it. Recipients must be Desk staff who can work.
- Dashboard: pending by person, overdue (held longer than the limit), average time held per desk, closed in 30 days, CSV.
- Notifications: file received, returned, overdue (existing Desk bell).
- Left out: digital signature, uploads (links only: storage is the owner's decision), dak/receipt register, drafting.

### #11 Task management (migration 0849, test scripts/test-0849.sql)
- Tables: task, task_assignee, task_item (checklist), task_comment (append-only).
- Status to do / in progress / blocked / done; priority; due date; optional link to a file or a request; recurrence daily / weekly / monthly (finishing a recurring task makes the next one).
- Roles: owner, desk admin and team lead create tasks and assign to anyone; agents create tasks for themselves; assignees update status, checklist and comment; viewers read only.
- Views: my tasks, assigned by me, team board, overdue; reports done on time percent and overdue by person with CSV.
- Reminders through the existing Desk bell: assigned, due soon (one day), overdue; sent by an hourly sweep.
- A task linked to a confidential file is visible only to people who can see that file.
- Left out: dependencies, time tracking, custom statuses, email reminders (bell only).
