# CampusTwin on phones

Everything made only for phones lives here (owner, 28 Dec 2026).

| File | What it is |
| --- | --- |
| `on-phone.ts` | says whether the request comes from a phone |
| `home/` | the home page of each role, drawn only for phones |
| `menu.tsx` | the full-screen menu |
| `sound-route.ts` | which of speaker, Bluetooth or headphones the call is heard on |
| `call.tsx` | the voice call, on the whole screen |
| `tables.tsx` | lists too wide for the screen, shown as blocks |
| `pages.css` | how every other page fits a phone |

The bars and the menu are styled at the end of `src/ui/shell.css`, the sheets from below at the end of `src/ui/kit.css`.

Rules: what is happening now comes first, then what waits for the person. Few words, short dates, nothing wider than the screen.
Test with a browser that says it is a phone; a narrow computer window gets the computer pages.

`white.css` makes the shared pages white with a soft shadow and gives them phone filters, buttons and lists; `title.tsx` is the page name at the top and the short names of the bottom bar; `block.tsx` is one item of a list (name, line, chips, button), used by `marks.tsx` and by the student's `Records` through its `phone` property; `home/verbs.ts` says what each "Needs you" button is called.

`subject.tsx` is the round coloured letter of a subject, the same colour everywhere; `due.ts` says a last day in words (overdue and today red, tomorrow amber). On a home (`home/parts.tsx`): `TopPages` are the round pictures in the blue top (they slide, the fifth half seen), `Waiting` (`home/waiting.tsx`) what needs the person, as white cards: a name, which one, the day in its colour, a button. In a list, `mark` is the result at the end of the row.

## How the product speaks (owner, 1 Jan 2027, after PhonePe, Groww and Flipkart)
- To the person, in the words they use: "you", "your", "we". "We'll let you know once it's approved", not "You will be told the decision".
- A title is five words at most. A button says what happens: "Submit", "Pay ₹12,000", "Get a fee letter".
- Something failed: say what, then what to do, calmly. "Couldn't save your changes. Please try again." Money: always say whether to pay again.
- Done: say it is done, then what comes next. "Leave applied! We'll let you know once it's approved."
- Empty: what will be here, or that all is well. "You're all caught up". A short line has no full stop.
- Short forms are normal: couldn't, isn't, you'll. No office language: "has been issued", "is not available just now", "raised".
