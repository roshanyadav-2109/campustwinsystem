// Help, one short page per part of the product. Plain language, no jargon. Safe for server and browser.

export type Topic = {
  id: string;
  title: string;
  /** Page addresses this help covers (the "?" in the top bar opens the first one that matches). */
  paths: string[];
  intro: string;
  steps: string[];
  tips?: string[];
  who?: string;
};

export const TOPICS: Topic[] = [
  {
    id: "home", title: "Home", paths: ["/home"],
    intro: "What needs you today.",
    steps: [
      "Check in and out from the Today box if your institution counts attendance.",
      "See your leave balance and apply for leave from the link beside it.",
      "HR and owners also see how many people are in, on leave, joining and leaving, and what is waiting.",
    ],
    tips: ["The bell at the top right lists new notices. Open one to go straight to the page it is about."],
  },
  {
    id: "attendance", title: "Attendance", paths: ["/attendance", "/register"],
    intro: "Your daily check-in, and the register HR and managers use.",
    steps: [
      "Press Check in when you start and Check out when you finish. At some places you scan a QR code at the gate instead.",
      "Forgot to check in, or the time is wrong? Tap the day and ask for a correction. Your approver decides.",
      "Managers and HR see everyone by day, and by month with late days and unpaid days.",
    ],
    tips: ["Days that have not happened yet are never counted as absent."],
  },
  {
    id: "leave", title: "Leave", paths: ["/leave"],
    intro: "Apply for leave, see what is left, and see who in your team is away.",
    steps: [
      "Choose the leave type, the dates and a short reason, then send it. Your approver is told.",
      "You get a notice when it is approved or turned down. You can cancel a request that is still waiting.",
      "Day off for extra work: worked on a holiday or week-off? Ask for a day off in return.",
    ],
    tips: ["Unpaid leave is cut from that month's salary."],
  },
  {
    id: "approvals", title: "Approvals", paths: ["/approvals"],
    intro: "Everything waiting for your decision: leave, attendance corrections and day off for extra work.",
    steps: [
      "Open a request, add a note if you like, then approve or reject.",
      "Going away? Under Going away, choose a colleague to approve on those dates.",
      "If a request waits too long, your own manager can decide it too.",
    ],
    who: "You see only the people who report to you, or whose approver handed over to you.",
  },
  {
    id: "employees", title: "Staff list", paths: ["/employees", "/profile"],
    intro: "The record of each person: job, dates, documents, family, qualifications and the service book.",
    steps: [
      "HR adds people one by one, or many from an Excel file. Every row is checked before it is saved.",
      "Each person's page keeps documents (with expiry dates), the service book of promotions and changes, and issued letters.",
      "Staff keep their own details up to date in My profile. Changes to bank and tax details go to HR for approval.",
    ],
    tips: ["PAN and bank details are shown hidden; opening them is logged."],
    who: "HR Head and HR Executive.",
  },
  {
    id: "organisation", title: "Leave types, shifts and departments", paths: ["/organisation", "/leave/policy", "/attendance/shifts", "/leave/team"],
    intro: "Set these up once.",
    steps: [
      "Add departments and job titles in Settings.",
      "In Leave, open Leave types. Add the types, then give everyone their leave for the year.",
      "In Attendance, open Shifts for working hours and week-offs, and Bring in machine attendance for a file from the machine.",
    ],
    who: "HR Head, HR Executive, and the account owner.",
  },
  {
    id: "letters", title: "Letters", paths: ["/letters"],
    intro: "Offer, appointment, confirmation, experience and other letters, with the details filled in for you.",
    steps: [
      "Open the person in Staff list, then Letters, and choose a letter.",
      "Check it, issue it, then print or save it. Each letter gets a number.",
    ],
    who: "HR Head and HR Executive.",
  },
  {
    id: "payroll", title: "Salary", paths: ["/payroll"],
    intro: "Each month: prepare the salary, check it, send it for approval, then pay.",
    steps: [
      "Open Monthly salary, choose the month and press Prepare salary. Checks show anything to look at.",
      "A different person approves. Whoever prepared it cannot.",
      "An approved salary cannot be changed. If something is wrong, cancel it and prepare it again.",
      "Download the register and the bank file from that month.",
    ],
    tips: ["Staff get a notice when payslips are ready."],
    who: "Payroll and HR Head prepare. Accounts and the owner see approved totals only.",
  },
  {
    id: "payslips", title: "Payslips", paths: ["/payslips"],
    intro: "Your payslips for approved months. You can print each one.",
    steps: ["Open a month to see earnings, deductions and net pay.", "Questions about a payslip? Contact payroll (see Who to contact on the Help page)."],
    who: "Only you can see your own payslips.",
  },
  {
    id: "exam-pay", title: "Exam duty pay", paths: ["/payroll/exam-pay"],
    intro: "Pay for exam duties: invigilation, scripts evaluated, papers set and moderated. The exam cell records the duties in CampusTwin and sends them once the exam is over.",
    steps: [
      "Set one rate per duty and choose how it is paid: with the next salary, or separately.",
      "Open an exam, check the counts and approve. People not on the staff list are linked first, in Settings, Eternity products.",
      "With salary, it is added to the next open month. Paid separately, record the date and reference once paid.",
    ],
    who: "Payroll and the HR Head approve; nobody approves their own exam pay.",
  },
  {
    id: "my-exam-pay", title: "Exam duties", paths: ["/exam-pay"],
    intro: "Your exam duties sent by the exam cell, and the pay HR approved for them.",
    steps: ["Amounts show once HR approves them. Questions about the duty counts go to the exam cell; about pay, to payroll."],
    who: "Only you can see your own exam pay.",
  },
  {
    id: "statutory", title: "PF, ESI and tax", paths: ["/statutory"],
    intro: "Provident fund, ESI, professional tax, labour welfare fund and income tax on salary.",
    steps: [
      "Fill in your registration numbers once.",
      "After the salary is approved, download the files for the month. Check them, then upload them to the portal yourself.",
      "Each person's PF and ESI choices are under More, PF and ESI choices.",
    ],
    who: "Payroll, HR Head and Accounts.",
  },
  {
    id: "claims", title: "Claims", paths: ["/claims"],
    intro: "Ask to be repaid for money you spent for work, with the receipt.",
    steps: ["Add the claim, the type and the amount, and attach the receipt.", "Your approver, then a second person, approve it.", "Approved claims are paid with your salary."],
  },
  {
    id: "loans", title: "Loans and advance pay", paths: ["/loans"],
    intro: "A loan or advance is paid back in instalments taken from salary.",
    steps: ["HR or payroll sets it up with the amount and the number of months.", "One instalment is cut from salary each month.", "You can see your balance here at any time."],
  },
  {
    id: "exits", title: "Leaving", paths: ["/exits", "/settlement"],
    intro: "Resignation, last day, no dues and the final settlement.",
    steps: [
      "A staff member resigns here, or HR records that they are leaving.",
      "Each department signs off no dues. HR holds the exit interview.",
      "Payroll prepares the full and final settlement. A different HR Head approves it.",
      "On the last day the person stops being paid and their relieving and experience letters can be issued.",
    ],
  },
  {
    id: "declaration", title: "Tax saving papers", paths: ["/declaration"],
    intro: "Tell payroll about your investments and other tax savings so the right tax is deducted.",
    steps: ["Enter your declaration early in the year and upload proofs when asked.", "Payroll checks the proofs. Tax in the payslip follows what has been accepted."],
  },
  {
    id: "recruitment", title: "Hiring", paths: ["/recruitment"],
    intro: "From an empty post to a new staff member.",
    steps: [
      "Ask for a new post in New jobs asked for. It needs approval before the post opens.",
      "Open the post. Applicants apply from your public careers page with their consent.",
      "Move applications through the stages, set up interviews, collect panel scores, make an offer.",
      "When the offer is accepted, add them to the staff list with one click.",
    ],
    tips: ["Old candidates are deleted after the months you set in Hiring settings."],
    who: "HR. Managers see their own post requests.",
  },
  {
    id: "interviews", title: "Interviews", paths: ["/interviews"],
    intro: "Interviews you have been asked to sit on.",
    steps: ["Open an interview to read the candidate's application.", "After it, enter your score and comments. You see only your own panels."],
  },
  {
    id: "onboarding", title: "Joining", paths: ["/onboarding"],
    intro: "A checklist for each new joiner: documents, accounts, welcome.",
    steps: ["HR gives each new joiner a checklist.", "Each task shows who does it and by when. Mark it done when finished."],
  },
  {
    id: "policies", title: "Policies", paths: ["/policies"],
    intro: "Rules and policies every member of staff reads and confirms.",
    steps: ["HR writes a policy and publishes it.", "Each person reads it and confirms.", "HR sees who has not read it. A changed text is read again."],
  },
  {
    id: "probation", title: "Trial period", paths: ["/probation"],
    intro: "Reviews of people whose trial period is ending.",
    steps: ["The head recommends: confirm, extend or do not confirm.", "HR decides. Confirming or extending is written to the service book."],
  },
  {
    id: "appraisal", title: "Yearly review", paths: ["/appraisal"],
    intro: "Yearly or half-yearly reviews.",
    steps: ["HR can write a review form (teaching, results, research) and choose it for a cycle.", "HR starts a review. Everyone sets goals.", "Each person reviews themselves, then their manager reviews them, and a second reviewer can add a view.", "HR sets the final ratings and issues the letters."],
  },
  {
    id: "promotion", title: "Promotion", paths: ["/promotion"],
    intro: "Promotion of teaching and other staff.",
    steps: ["Start a promotion file.", "Fill in each section and add proof.", "The committee reviews in stages; the outcome is written to the service book."],
  },
  {
    id: "training", title: "Training", paths: ["/training"],
    intro: "Courses and workshops attended, kept on your record.",
    steps: ["Add a training with dates and a certificate.", "HR verifies it. Verified training counts toward review and promotion."],
  },
  {
    id: "reports", title: "Reports", paths: ["/reports"],
    intro: "Ready-made reports with filters, and a download for each.",
    steps: [
      "Pick a report, set the filters, and the table updates.",
      "Download as a spreadsheet file (CSV). Every download is written to the access log.",
      "People reports are for HR. Salary cost and the PF, ESI and tax summary are for payroll, the HR Head and Accounts.",
    ],
    tips: [
      "The account owner sees salary cost as totals and groups of three or more people. Smaller groups are folded together so no one's pay can be worked out.",
      "Birthdays show day and month only, never the year.",
    ],
  },
  {
    id: "notifications", title: "Notifications", paths: ["/notifications"],
    intro: "The bell lists things that need you or that happened to you.",
    steps: [
      "You are told when something waits for your approval, your leave is decided, a payslip is ready, a document or trial period is about to end, or an interview is set up for you.",
      "Open a notice to go to the page; it is then marked read.",
      "Choose what you want to hear about on the Notifications page.",
      "Email and WhatsApp work once your HR office turns them on.",
    ],
  },
  {
    id: "settings", title: "Settings", paths: ["/settings"],
    intro: "Everything about your institution, sign-in, messages, links and your plan.",
    steps: [
      "Roles: give someone HR Head, HR Executive, Payroll or Accounts. Managers and other staff need no role.",
      "Plan and bills shows your plan, trial days left and invoices.",
      "The access log records who looked at or changed sensitive things, and every download.",
    ],
    who: "The account owner and the HR Head.",
  },
];

export function topicFor(path: string): Topic | null {
  let best: { t: Topic; len: number } | null = null;
  for (const t of TOPICS) {
    for (const p of t.paths) {
      if ((path === p || path.startsWith(p + "/")) && (!best || p.length > best.len)) best = { t, len: p.length };
    }
  }
  return best?.t ?? null;
}

export const topicById = (id: string) => TOPICS.find((t) => t.id === id) ?? null;
