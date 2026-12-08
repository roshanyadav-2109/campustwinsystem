# Tester issue list

Found by the owner while checking the live QA group (Vidyanidhi Education Group (QA), VNU Jaipur campus), 8 Dec 2026.
Owner's decision: **note only, do not fix yet**. Testers will be hired to reproduce, confirm and work through these.
Each item: where it was seen, what happens, what should happen.

## Bugs

### 1. Home tab does not return to Home
- **Where:** CampusTwin, after signing in (seen on VNU Jaipur).
- **What happens:** open any other tab, then click Home. The Home screen does not come back.
- **Expected:** Home always opens the role's home screen, from any tab.

### 2. Students and faculty are asked to name their device
- **Where:** CampusTwin sign-in / second-step set-up (device naming step).
- **What happens:** students and faculty get the "name this device" step.
- **Expected:** students and faculty skip device naming. Only office / admin logins (if anyone) need it. Testers to confirm with the owner which roles, if any, keep it.

### 3. Searching a roll number from the campus office says "You don't have access to this page"
- **Where:** CampusTwin, campus office login (e.g. office@ of VNU Jaipur), global search: type a student's roll / admission number and open the result.
- **What happens:** "You don't have access to this page".
- **Expected:** the office opens that student's page. Check every result type in search lands on a page the searching role can open (no result that leads to a refusal).

### 4. Dropdown options show on a black background
- **Where:** seen on the student's Outside credits form (Platform: SWAYAM / NPTEL / MOOC / Other). Likely every native dropdown in every product.
- **What happens:** the open list shows the unselected options as dark text on a black background; only the highlighted option is readable.
- **Expected:** a balanced, readable list in light mode and dark mode (light background, dark text; clear highlight), the same in every product.

### 5. Required fields must show an asterisk, everywhere
- **Where:** every form in every Eternity product and CampusTwin.
- **What happens:** some required inputs and dropdowns have no asterisk.
- **Expected (owner: strictly):** every input, dropdown, date or file field that must be filled carries an asterisk, without exception. Testers to sweep every form, product by product.

### 6. Changing the section in the black bar (rail) does not open its first tab
- **Where:** products with the black left bar and a secondary bar (CampusTwin console-style shells and the Eternity products).
- **What happens:** clicking another icon in the black bar does not change the screen.
- **Expected:** clicking an icon opens that section on the first tab of its secondary bar.

### 7. TALK should open in a new browser tab
- **Where:** the TALK entry in the bar (colleges and universities).
- **Expected:** TALK opens in a new browser tab, leaving the current screen as it is.

## Feature to plan

### 8. Additional / outside courses (SWAYAM, NPTEL, MOOC): the university's rule, chosen in course registration
Today the student only reports an outside course after finishing it (Outside credits). Keep that, and add a per-institution
**switch** (university / college setting, per programme if the code allows) with three rules:

| Rule | What the student sees in course registration |
|---|---|
| **Choose from the list** | The university prescribes a list of outside courses; the student picks from that list only. |
| **All compulsory** | The university prescribes the courses and every one of them must be done (no choice). |
| **Free choice** | No list from the university; the student may take any outside course. |

- The choice is made **at course registration** (the student registers for the outside course like any other), not only reported after completion.
- After completion the student still reports it (certificate, score) as now: "if extra done, then informing" stays.
- Edition fit: colleges and universities only (schools have no credits).
- Compare first (India: SWAYAM / NPTEL credit-transfer rules under UGC; global equivalents) before building.
