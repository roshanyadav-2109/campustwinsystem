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
    intro: "Your starting page. It shows what needs you today.",
    steps: [
      "Check in and out from the Today box if your organisation counts attendance.",
      "See your leave balance and apply for leave from the link beside it.",
      "HR and owners also see people numbers: headcount, joiners, leavers, who is on leave, and what is waiting.",
    ],
    tips: ["The bell at the top right lists new notices. Open one to go straight to the page it is about."],
  },
  {
    id: "attendance", title: "Attendance", paths: ["/attendance", "/register"],
    intro: "Your daily check-in, and the register HR and managers use.",
    steps: [
      "Press Check in when you start and Check out when you finish. A QR code may be used instead at your workplace.",
      "Forgot to check in, or the time is wrong? Ask for a fix with the reason. Your approver decides.",
      "Managers and HR see the register for any day and a monthly summary with late days and loss of pay.",
    ],
    tips: ["Days that have not happened yet are never counted as absent."],
  },
  {
    id: "leave", title: "Leave", paths: ["/leave"],
    intro: "Apply for leave, see what is left, and see who in your team is away.",
    steps: [
      "Choose the leave type, the dates and a short reason, then send it. Your approver is told.",
      "You get a notice when it is approved or turned down. You can cancel a request that is still waiting.",
      "Comp-off: worked on a holiday or week-off? Ask for a comp-off day.",
    ],
    tips: ["Unpaid leave becomes loss of pay in the month's payroll."],
  },
  {
    id: "approvals", title: "Approvals", paths: ["/approvals"],
    intro: "Everything waiting for your decision: leave, attendance fixes and comp-off.",
    steps: [
      "Open a request, add a note if you like, then approve or reject.",
      "Going away? Hand over to a colleague for those dates with Delegate.",
      "A request that waits too long also goes to your own manager.",
    ],
    who: "You see only the people who report to you, or whose approver handed over to you.",
  },
  {
    id: "employees", title: "Employees", paths: ["/employees", "/profile"],
    intro: "The record of each person: job, dates, documents, family, qualifications and the service book.",
    steps: [
      "HR adds people one by one, or imports a spreadsheet. The import checks every row before anything is saved.",
      "Each person's page keeps documents (with expiry dates), the service book of promotions and changes, and issued letters.",
      "Employees see and keep their own details up to date from My profile. Changes to bank and tax details go to HR for approval.",
    ],
    tips: ["PAN and bank details are shown hidden; opening them is logged."],
    who: "HR Head and HR Executive.",
  },
  {
    id: "organisation", title: "Organisation and leave policy", paths: ["/organisation", "/leave/policy", "/attendance/shifts", "/leave/team"],
    intro: "Set the organisation up once: departments, designations, locations, leave types, holidays and shifts.",
    steps: [
      "Add departments and designations under Organisation.",
      "Under Leave policy, create leave types (quota, paid or unpaid, carry forward) and give everyone their year's leave.",
      "Shifts and punches sets working hours, week-offs and imports from a punch machine.",
    ],
    who: "HR Head, HR Executive, and the account owner.",
  },
  {
    id: "letters", title: "Letters", paths: ["/letters"],
    intro: "Offer, appointment, confirmation, experience and other letters, made from templates.",
    steps: [
      "Pick a template and a person. The letter fills in their details.",
      "Check it, issue it, then print or save it. Each letter gets a number.",
    ],
    who: "HR Head and HR Executive.",
  },
  {
    id: "payroll", title: "Payroll", paths: ["/payroll"],
    intro: "Each month: prepare the run, check it, send it for approval, then pay.",
    steps: [
      "Payroll starts a run for a finished month and calculates it. Checks show anything that needs a look.",
      "A different person approves. The person who prepared or calculated a run cannot approve it.",
      "Once approved a run cannot be changed; if something is wrong, reverse it and run again.",
      "Download the register and the bank file from the run.",
    ],
    tips: ["Employees get a notice when payslips are ready."],
    who: "Payroll and HR Head prepare. Accounts and the owner see approved totals only.",
  },
  {
    id: "payslips", title: "My payslips", paths: ["/payslips"],
    intro: "Your payslips for approved months. You can print each one.",
    steps: ["Open a month to see earnings, deductions and net pay.", "Questions about a payslip? Contact payroll (see Who to contact on the Help page)."],
    who: "Only you can see your own payslips.",
  },
  {
    id: "exam-pay", title: "Exam duty pay", paths: ["/payroll/exam-pay"],
    intro: "Pay for exam duties: invigilation, scripts evaluated, papers set and moderated. The exam cell records the duties in CampusTwin and sends them once the exam is over.",
    steps: [
      "Set one rate per duty and choose how it is paid: with the next payroll run, or as a separate payout.",
      "Open an exam, check the counts and approve. People not yet matched to an employee are linked in Employees first.",
      "With payroll, the pay goes into the next open month as Exam duty pay. With a separate payout, record the date and reference once paid; Finance gets the entry when Payroll into Finance is on.",
    ],
    who: "Payroll and the HR Head approve; nobody approves their own exam pay.",
  },
  {
    id: "my-exam-pay", title: "Exam duties and pay", paths: ["/exam-pay"],
    intro: "Your exam duties sent by the exam cell, and the pay HR approved for them.",
    steps: ["Amounts show once HR approves them. Questions about the duty counts go to the exam cell; about pay, to payroll."],
    who: "Only you can see your own exam pay.",
  },
  {
    id: "statutory", title: "Statutory", paths: ["/statutory"],
    intro: "Provident fund, ESI, professional tax, labour welfare fund and income tax on salary.",
    steps: [
      "Fill in the organisation's registration details once.",
      "After a run is approved, download the upload-ready files for the month. Check them, then upload to the portal yourself.",
      "Each person's PF and ESI options are under Statutory options.",
    ],
    who: "Payroll, HR Head and Accounts.",
  },
  {
    id: "claims", title: "Claims", paths: ["/claims"],
    intro: "Ask to be repaid for money you spent for work, with the receipt.",
    steps: ["Add the claim, the type and the amount, and attach the receipt.", "Your approver, then a second person, approve it.", "Approved claims are paid with the next payroll."],
  },
  {
    id: "loans", title: "Loans and advances", paths: ["/loans"],
    intro: "A loan or advance is paid back in instalments taken from salary.",
    steps: ["HR or payroll sets it up with the amount and the number of months.", "Each month one instalment is taken in payroll.", "You can see your balance here at any time."],
  },
  {
    id: "exits", title: "Exits", paths: ["/exits", "/settlement"],
    intro: "Resignation, last day, clearance and the final settlement.",
    steps: [
      "An employee resigns here, or HR records a separation.",
      "Each department confirms clearance. HR holds the exit interview.",
      "Payroll prepares the full and final settlement. A different HR Head approves it.",
      "On the last day the person stops being paid and their relieving and experience letters can be issued.",
    ],
  },
  {
    id: "declaration", title: "Tax declaration", paths: ["/declaration"],
    intro: "Tell payroll about your investments and other tax savings so the right tax is deducted.",
    steps: ["Enter your declaration early in the year and upload proofs when asked.", "Payroll checks the proofs. Tax in the payslip follows what has been accepted."],
  },
  {
    id: "recruitment", title: "Recruitment", paths: ["/recruitment"],
    intro: "From a vacancy to a new employee.",
    steps: [
      "Raise a requisition; it needs approval before a post can open.",
      "Open the post. Applicants apply from your public careers page with their consent.",
      "Move applications through the stages, set up interviews, collect panel scores, make an offer.",
      "When the offer is accepted, one click makes the employee, with no retyping.",
    ],
    tips: ["Candidate data is deleted after the retention period you set."],
    who: "HR. Managers see their own requisitions.",
  },
  {
    id: "interviews", title: "My interviews", paths: ["/interviews"],
    intro: "Interviews you have been asked to sit on.",
    steps: ["Open an interview to read the candidate's application.", "After it, enter your score and comments. You see only your own panels."],
  },
  {
    id: "onboarding", title: "Onboarding", paths: ["/onboarding"],
    intro: "A checklist for each new joiner: documents, accounts, welcome.",
    steps: ["HR starts the checklist from a template when a person joins.", "Each task has an owner and a due date. Tick it off when done."],
  },
  {
    id: "policies", title: "Staff policies", paths: ["/policies"],
    intro: "Rules and policies every member of staff reads and confirms.",
    steps: ["HR writes a policy and publishes it.", "Each person reads it and confirms.", "HR sees who has not read it. A changed text is read again."],
  },
  {
    id: "probation", title: "Probation", paths: ["/probation"],
    intro: "Reviews of people whose probation is ending.",
    steps: ["The head recommends: confirm, extend or do not confirm.", "HR decides. Confirming or extending is written to the service book."],
  },
  {
    id: "appraisal", title: "Appraisal", paths: ["/appraisal"],
    intro: "Yearly or half-yearly reviews.",
    steps: ["HR can write an appraisal form (teaching, results, research) and choose it for a cycle.", "HR opens a cycle. Everyone sets goals.", "Each person reviews themselves, then their manager reviews them, and a second reviewer can add a view.", "HR calibrates and issues the final letters."],
  },
  {
    id: "promotion", title: "Promotion files", paths: ["/promotion"],
    intro: "Career advancement cases for teaching and other staff.",
    steps: ["Open a case from the template (scored or without a score).", "Add claims and evidence.", "The committee reviews in stages; the outcome is written to the service book."],
  },
  {
    id: "training", title: "Training", paths: ["/training"],
    intro: "Courses and workshops attended, kept on your record.",
    steps: ["Add a training with dates and a certificate.", "HR verifies it. Verified training counts toward appraisal and promotion."],
  },
  {
    id: "reports", title: "Reports", paths: ["/reports"],
    intro: "Ready-made reports with filters, and a download for each.",
    steps: [
      "Pick a report, set the filters, and the table updates.",
      "Download as a spreadsheet file (CSV). Every download is written to the access log.",
      "People reports are for HR. Payroll cost and the statutory summary are for payroll, the HR Head and Accounts.",
    ],
    tips: [
      "The account owner sees payroll cost as totals and groups of three or more people. Smaller groups are folded together so no one's pay can be worked out.",
      "Birthdays show day and month only, never the year.",
    ],
  },
  {
    id: "notifications", title: "Notifications", paths: ["/notifications"],
    intro: "The bell lists things that need you or that happened to you.",
    steps: [
      "You are told when something waits for your approval, your leave is decided, a payslip is ready, a document or probation is about to end, or an interview is set up for you.",
      "Open a notice to go to the page; it is then marked read.",
      "Choose what you want to hear about on the Notifications page.",
      "Email and WhatsApp stay off until your organisation chooses a provider.",
    ],
  },
  {
    id: "settings", title: "Settings", paths: ["/settings"],
    intro: "Branding, locations, roles, billing and the access log.",
    steps: [
      "Roles: give someone HR Head, HR Executive, Payroll or Accounts. Approvers and employees need no setting.",
      "Billing shows your plan, trial days left and invoices.",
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
