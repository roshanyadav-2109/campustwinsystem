# Investor demo (owner, 14 Dec 2026)

**Open:** https://demo.campustwin.org — no login. It signs you in as the University edition's Vice Chancellor
(Vidyanidhi University, Jaipur campus) and lands on the dashboard. No password, no second step, no device name.

**Switch:** the "Demo" pill at the bottom right of every page (CampusTwin, Finance, HRMS, Alumni, Placement) opens a small
panel: Edition (University / College / School), Product (CampusTwin, Finance, HRMS, Alumni, Placement), then "Sign in as"
a role. One click signs in as that account and opens the right product.

| Edition | Institution | CampusTwin roles |
|---|---|---|
| University | Vidyanidhi University, Jaipur campus | Vice Chancellor, Registrar, Head of Department, Exam cell, Faculty, Faculty mentor, Student (senior with results and a backlog), Office, IT coordinator, Main admin |
| College | Vidyanidhi College of Science, Udaipur (runs its own exams) | Principal, Head of Department, Exam cell, Faculty, Faculty mentor, Student, Office, IT coordinator, Main admin |
| School | Vidyanidhi Public School, Jaipur | Principal, Teacher, Class teacher, Student, Parent (several children), Office, IT coordinator, Main admin |

Other products, per edition: Finance (Group finance head, Accountant), HRMS (HR admin, Group HR head, Employee self-service
with payslips), Alumni (Alumni office; colleges and universities only), Placement (Placement officer, Student; colleges and
universities only). Operations and Desk are not shown in the demo (switcher and every "Eternity products" menu).

**Before a meeting:** reset the demo to a clean copy, on the server:
`ssh root@62.72.29.5 /srv/eternity/demo/demo.sh seed` (a few minutes). It reloads live's newest backup, then the demo fills,
the sign-in lists, the switcher list and the polish (names without "(QA)", salaries and last month's payroll paid).
`demo.sh logins` re-runs only the lists and polish.

**How it is built:** `sandbox.demo_switch` (deploy/eternity-db/demo/demo-switch.sql, demo database only), `/demo-switch` in
CampusTwin (src/app/demo-switch), the panel in each product (`components/demo-switcher*.tsx`). Shown and working only in the
demo build, and only when the demo database answers that it is the demo (src/lib/sandbox.ts); live never has it.
