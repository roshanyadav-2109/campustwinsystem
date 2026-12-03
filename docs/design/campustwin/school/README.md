# School edition: users

| User | Who they are | What they need from the design |
|---|---|---|
| Student | A child, 5 to 17 | Very few choices, plain words, nothing that feels like admin software. Sees own timetable, homework, marks, notices. |
| Parent | Main user at home, often on a phone, mixed comfort with tech, may prefer Hindi or a regional language later | Answer in one look: is my child present, what is due, what did the school send. Big tap targets. Switch between children. |
| Class teacher / teacher | Busy, marks attendance every day, enters marks each term | Fastest possible daily tasks. Attendance in under 30 seconds. |
| Office | Fee counter, admissions, certificates, all day on a PC | Dense, keyboard friendly, fast search by name or admission number. |
| Principal | Wants the state of the school at a glance | Overview numbers and things waiting for approval. |

Rules that come from this:
- The student never gets a private chat with staff.
- Parent is the main home user, so parent screens are designed first for the phone.
- Words follow `src/editions/school` (Class, Section, Term, Class teacher, Report card).
