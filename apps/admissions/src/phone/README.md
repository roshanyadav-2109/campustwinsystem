# Admissions on phones

Everything made only for phones lives here, apart from the computer design (owner, 28 Dec 2026: the same in every product).

| File | What it is |
| --- | --- |
| `on-phone.ts` | says whether the request comes from a phone |
| `menu.tsx` | the full-screen menu |
| `list.tsx` | the pieces of a phone list: rows, groups, a strip of numbers |
| `home/`, `leads/`, ... | the phone screen of each page, one folder for each part of the product |
| `public/` | the pages without a sign-in of the office: the applicant's applications, one application, the partner portal |
| `pages.css` | side sheets from below, and how pages without a phone screen of their own fit |

A page reads its data once and then draws `src/phone/...` on a phone or the wide layout on a computer. Data, permissions, forms and server actions are shared.
Rules: what is happening now comes first. Few words, short dates, nothing wider than the screen.
Test with a browser that says it is a phone; a narrow computer window gets the computer pages.
