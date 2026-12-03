# College and university edition: users

College and university share one design. A file under `src/editions/college` or
`src/editions/university` only adds what is truly different (for example campuses and
the university-level roles).

| User | Who they are | What they need from the design |
|---|---|---|
| Student | An adult, 17+, manages their own records | Self-service: course registration, credits, attendance per subject against the minimum, fees, fee letters and loan documents, leave and medical or event requests. Denser than school. |
| Parent | Secondary; may not be a user at all | No parent-first design. |
| Faculty | Teaches courses, may also look after a section, may hold positions (HoD, Dean) | Today's classes, attendance per course, marks, requests waiting on them. |
| Office and exam department | Registration, fees, exams, locks | Dense lists, bulk actions, clear lock states. |
| VC, Dean, Director, HoD | Institution-named titles with fixed access and scope | Overview for their scope (department, school, campus) and approvals. |

Rules that come from this:
- TALK forum is higher-ed only (no schools, no parents).
- Multi-campus: a campus picker in the top bar for people who work across campuses.
- Loans and fee letters exist only here (`session.school.higherEd`).
- Words follow `src/editions/college` and `src/editions/university`.
