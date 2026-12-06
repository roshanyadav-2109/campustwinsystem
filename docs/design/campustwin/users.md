# Users

One design for school, college and university. What changes by edition is content
(words, menu items, modules), never the look or the layout. Words and routes come from
`src/editions/*`.

| User | School | College / university | Design need |
|---|---|---|---|
| Student | Child, 5 to 17 | Adult, self-service (registration, credits, fee letters, loans) | Few choices, plain words, own data only |
| Parent | Main user at home, often on a phone | Secondary or absent | Answer in one look: present, due, new. Child switcher. |
| Teacher / faculty | Daily attendance, term marks | Courses, sections, positions (HoD, Dean) | Fastest daily tasks; requests waiting on them |
| Office / exam department | Fee counter, admissions, certificates | Registration, fees, exams, locks | Dense lists, keyboard, fast search, bulk actions |
| Principal / VC, Dean, Director | State of the institution | Same, for their scope (department, campus) | Key numbers and approvals |

Content rules by edition (same design):
- No private chat between students and staff.
- TALK forum: college and university only.
- Loans and fee letters: college and university only (`session.school.higherEd`).
- Campus picker in the top bar only for people with more than one campus.
