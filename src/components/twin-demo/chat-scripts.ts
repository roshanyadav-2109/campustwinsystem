// Twin AI's scripted conversations for the investor demo (no model is called). Picked by product and role; SAME FILE in
// CampusTwin and every Eternity app. Links go to real pages of the product the chat is open in.
import type { TwinCtx } from "./scenarios";

export type Card =
  | { kind: "table"; title: string; head: string[]; rows: string[][]; foot?: string }
  | { kind: "stats"; title: string; items: [string, string][]; foot?: string }
  | { kind: "list" | "draft"; title: string; items: string[]; foot?: string };
export type Turn = {
  user: string;
  file?: { name: string; kind: "xlsx" | "pdf" | "csv"; size: string };
  notes?: string[];
  reply: string;
  card?: Card;
  links?: { label: string; href: string }[];
};
export type ChatScript = { title: string; turns: Turn[] };

export function chatScript(c: TwinCtx): ChatScript {
  const he = c.edition === "college" || c.edition === "university";
  const sec = he ? (c.edition === "university" ? "BTech CSE Year 1-A" : "BSc CS Year 1-A") : "Class VI-A";
  const r = c.role;
  if (c.product === "finance") return {
    title: "Finance assistant",
    turns: [
      { user: "Reconcile the November bank statement.", file: { name: "HDFC statement Nov 2026.pdf", kind: "pdf", size: "412 KB" },
        notes: ["Reading HDFC statement Nov 2026.pdf, 6 pages", "Matching 318 lines to receipts and payments"],
        reply: "Done. 301 of 318 lines match the books exactly. 17 need you: 12 UPI fee credits without a student reference and 5 bank charges not yet booked.",
        card: { kind: "stats", title: "November, Main current account", items: [["Matched", "301"], ["Need a look", "17"], ["Difference", "Rs 4,180"]], foot: "Closing balance agrees after the 5 charges are booked." },
        links: [{ label: "Open Match", href: "/bank/match" }, { label: "Bank accounts", href: "/bank" }] },
      { user: "Book the 5 bank charges to bank charges expense.",
        notes: ["Drafting 5 payment vouchers"],
        reply: "Five vouchers are drafted for Rs 4,180 in total. They wait for your approval before they post.",
        card: { kind: "table", title: "Draft vouchers", head: ["Date", "Narration", "Amount"], rows: [["03 Nov", "SMS alert charges", "Rs 59"], ["10 Nov", "NEFT charges, 14 payments", "Rs 826"], ["17 Nov", "Cheque book issue", "Rs 295"], ["24 Nov", "Cash handling charges", "Rs 2,360"], ["30 Nov", "Quarterly maintenance", "Rs 640"]] },
        links: [{ label: "Approvals", href: "/approvals" }] },
      { user: "Which fees are overdue by more than 30 days?",
        notes: ["Checking dues across 9 sets of books"],
        reply: "Rs 18.6 lakh is overdue by more than 30 days, from 214 students. Three programmes hold 61% of it. I can send polite reminders to the parents in one go.",
        card: { kind: "table", title: "Overdue more than 30 days", head: ["Programme", "Students", "Due"], rows: [["BTech CSE Year 2", "48", "!Rs 5.2 lakh"], ["MBA Year 1", "31", "!Rs 3.9 lakh"], ["BCom Year 3", "27", "Rs 2.3 lakh"]] },
        links: [{ label: "Defaulters", href: "/fees/defaulters" }, { label: "Reminders", href: "/fees/reminders" }] },
    ],
  };
  if (c.product === "hr") return {
    title: "HR assistant",
    turns: [
      { user: "Run December payroll.",
        notes: ["Reading attendance and approved leave for 1 to 31 Dec", "Calculating salaries, PF, ESI and TDS"],
        reply: "December payroll is calculated for 146 people. 143 are the same as November. Three differ and are worth a look before approval.",
        card: { kind: "stats", title: "December 2026", items: [["People", "146"], ["Gross", "Rs 71.4 lakh"], ["Net pay", "Rs 63.9 lakh"]], foot: "3 exceptions: 2 unpaid leave days, 1 new joiner on prorated pay." },
        links: [{ label: "Open Payroll", href: "/payroll" }] },
      { user: "Show me the three that differ.",
        reply: "Here they are. All three follow the rules; nothing needs fixing unless you want to waive the unpaid leave.",
        card: { kind: "table", title: "Exceptions", head: ["Person", "Why", "Change"], rows: [["Ritu Sharma", "2 days unpaid leave", "!- Rs 3,870"], ["Mohit Jain", "Joined 9 Dec", "!Prorated 23 days"], ["Kavita Rao", "Increment from 1 Dec", "+ Rs 4,500"]] },
        links: [{ label: "Leave", href: "/leave" }] },
      { user: "Who is on leave tomorrow?",
        notes: ["Checking approved leave and the holiday list"],
        reply: "Four people are on approved leave tomorrow. Two classes need cover; I have suggested substitutes with free periods.",
        card: { kind: "list", title: "On leave tomorrow", items: ["Anita Verma, casual leave", "Deepak Soni, medical leave", "Pooja Mathur, earned leave", "Sanjay Gupta, on duty (exam centre)"] },
        links: [{ label: "Leave", href: "/leave" }] },
    ],
  };
  if (c.product === "alumni") return {
    title: "Alumni assistant",
    turns: [
      { user: "Find alumni working at Google or Microsoft in Bengaluru who can mentor final-year students.",
        notes: ["Searching 8,240 alumni profiles"],
        reply: "I found 23 alumni in Bengaluru at those two companies. 9 have already said yes to mentoring.",
        card: { kind: "table", title: "Willing to mentor", head: ["Name", "Batch", "Role"], rows: [["Neha Agarwal", "2014", "Staff engineer, Google"], ["Rahul Khandelwal", "2016", "Product manager, Microsoft"], ["Sneha Jain", "2012", "Engineering manager, Google"]] },
        links: [{ label: "Mentoring", href: "/mentoring" }, { label: "Directory", href: "/directory" }] },
      { user: "Draft an invite for them for a mentoring evening on 10 January.",
        reply: "Here is a draft. It goes out from the alumni office with an RSVP link once you approve it.",
        card: { kind: "draft", title: "Invite", items: ["Subject: Mentor our final-year students, 10 January", "Dear {first name}, our final-year students would value an hour of your time…", "6 to 8 pm, online or on campus. RSVP by 5 January."] },
        links: [{ label: "Events", href: "/events" }] },
      { user: "How did the year-end giving campaign do?",
        reply: "Rs 12.4 lakh from 386 donors, 24% more than last year. Batch 2009 gave the most.",
        card: { kind: "stats", title: "Year-end campaign", items: [["Raised", "Rs 12.4 lakh"], ["Donors", "386"], ["vs last year", "+24%"]] },
        links: [{ label: "Giving", href: "/giving" }] },
    ],
  };
  if (c.product === "placement") return {
    title: "Placement assistant",
    turns: [
      { user: "Which students are eligible for the Infosys drive? 60% throughout, no active backlogs.",
        notes: ["Checking marks and backlogs of 412 final-year students"],
        reply: "184 students meet the criteria. 21 more would qualify if one backlog clears in the December results.",
        card: { kind: "stats", title: "Infosys, Systems Engineer", items: [["Eligible", "184"], ["Almost", "21"], ["Not eligible", "207"]] },
        links: [{ label: "Placement office", href: "/office" }] },
      { user: "Shortlist the top 60 by CGPA and schedule round 2 interviews next Tuesday.",
        notes: ["Ranking by CGPA", "Booking 6 panels, 10 slots each"],
        reply: "60 students are shortlisted and slots are drafted from 9:30 to 4:30 in six rooms. Students get the slot on their phone once you confirm.",
        card: { kind: "table", title: "Round 2 slots", head: ["Room", "Panel", "Students"], rows: [["Seminar hall A", "Panel 1", "10"], ["Seminar hall B", "Panel 2", "10"], ["Lab 3", "Panels 3 to 6", "40"]] } },
      { user: "How is placement going this season?",
        reply: "62% of eligible students are placed so far, with a median offer of Rs 7.2 lakh. Last year at this point it was 54%.",
        card: { kind: "stats", title: "Season 2026-27", items: [["Placed", "62%"], ["Median offer", "Rs 7.2 lakh"], ["Companies", "48"]] } },
    ],
  };
  // CampusTwin
  if (r === "student") return {
    title: "Your study assistant",
    turns: [
      { user: "How many classes can I miss and still stay above 75%?",
        notes: ["Reading your attendance in 6 subjects"],
        reply: "You are at 81% overall. Data Structures is the tight one: you can miss only 2 more of the 18 classes left. In the others you have room for 4 to 6.",
        card: { kind: "table", title: "Room to miss, to stay at 75%", head: ["Subject", "Now", "Can miss"], rows: [["Data Structures", "!77%", "!2"], ["Mathematics III", "82%", "5"], ["Digital Logic", "84%", "6"]] },
        links: [{ label: "My attendance", href: "/dashboard/attendance" }] },
      { user: "What is due this week?",
        reply: "Three things: a DBMS assignment on Wednesday, a Maths quiz on Thursday and the lab record on Friday.",
        card: { kind: "list", title: "Due this week", items: ["Wed: DBMS assignment 3, ER diagrams", "Thu: Maths quiz, Unit 2 (20 marks)", "Fri: Digital Logic lab record"] },
        links: [{ label: "Homework", href: "/dashboard/homework" }] },
      { user: "Make me 5 practice questions on Unit 2 of Maths.",
        reply: "Here are five, from easy to hard. Answers unlock when you submit.",
        card: { kind: "draft", title: "Practice, Unit 2", items: ["Find the rank of a 3x3 matrix", "Solve a system by Gauss elimination", "Eigenvalues of a 2x2 matrix", "Check if a set of vectors is a basis", "Diagonalise a symmetric matrix"] } },
    ],
  };
  if (r === "guardian") return {
    title: "Parent assistant",
    turns: [
      { user: "How is my child doing this term?",
        notes: ["Reading attendance, marks and teacher notes"],
        reply: "Doing well. Attendance is 94%, marks are up in Maths and Science, and the class teacher noted better participation. English writing could use practice.",
        card: { kind: "stats", title: "This term", items: [["Attendance", "94%"], ["Average", "78%"], ["Rank change", "+6"]] },
        links: [{ label: "Progress", href: "/dashboard/progress" }] },
      { user: "Are any fees pending?",
        reply: "The third instalment of Rs 18,500 is due on 10 January. You can pay online now and the receipt comes on WhatsApp.",
        links: [{ label: "Fees", href: "/dashboard/fees" }] },
      { user: "Apply leave for Friday, family function.",
        reply: "Drafted a one-day leave for Friday. The class teacher sees it once you confirm.",
        links: [{ label: "Leave", href: "/dashboard/leave" }] },
    ],
  };
  if (r === "class_teacher" || r === "subject_teacher") return {
    title: "Teaching assistant",
    turns: [
      { user: "Make a 20-mark quiz on Unit 2 for " + sec + ".",
        notes: ["Reading the Unit 2 syllabus and last year's papers", "Balancing easy, medium and hard"],
        reply: "Here is a draft: 10 one-mark questions and 5 two-mark questions, mapped to the course outcomes. Edit anything before you publish.",
        card: { kind: "draft", title: "Quiz, Unit 2 (20 marks, 30 minutes)", items: ["Q1-Q10: one mark each, multiple choice", "Q11: two marks, short answer", "Q12: two marks, worked problem", "Q13-Q15: two marks each, apply the concept"], foot: "Outcomes covered: CO2, CO3" },
        links: [{ label: "Tests", href: "/dashboard/tests" }] },
      { user: "Who has been absent three days in a row?",
        reply: "Two students. Parents were alerted automatically on day two; one has sent a medical note.",
        card: { kind: "table", title: "Absent 3 days running", head: ["Student", "Days", "Note"], rows: [["Rohan Mehta", "!3", "None yet"], ["Kavya Singh", "3", "Medical note sent"]] },
        links: [{ label: "Attendance", href: "/dashboard/attendance" }] },
      { user: "Draft a note to parents about next week's test.",
        reply: "Drafted. It goes to the parents of " + sec + " once you send it.",
        card: { kind: "draft", title: "Note to parents", items: ["Dear parents, a 20-mark test on Unit 2 is on Thursday.", "Practice questions are on CampusTwin under Homework.", "Please make sure your child revises the worked examples."] },
        links: [{ label: "Announcements", href: "/dashboard/announcements" }] },
    ],
  };
  if (r === "principal" || r === "management") return {
    title: "Head's assistant",
    turns: [
      { user: "Summarise today's attendance.",
        notes: ["Reading attendance across all classes"],
        reply: "Students 92.4% present, staff 96%. Two sections are below 85% and one teacher has not marked attendance yet.",
        card: { kind: "stats", title: "Today", items: [["Students", "92.4%"], ["Staff", "96%"], ["Not marked", "1"]] },
        links: [{ label: "Attendance", href: "/dashboard/attendance" }] },
      { user: "Which classes are behind on the syllabus?",
        reply: "Three are more than two weeks behind. Each has a catch-up plan drafted with the teacher.",
        card: { kind: "table", title: "Behind on syllabus", head: ["Class", "Subject", "Behind"], rows: [[sec, "Mathematics", "!3 weeks"], [he ? "MBA Year 1-B" : "Class IX-B", "Science", "2 weeks"], [he ? "BTech CSE Year 2-A" : "Class VII-A", "English", "2 weeks"]] },
        links: [{ label: "Lessons", href: "/dashboard/lessons" }] },
      { user: "How are fee collections this month?",
        reply: "84% of this month's dues are in, ahead of last year. Online payments are 71% of the total.",
        card: { kind: "stats", title: "This month", items: [["Collected", "84%"], ["Online", "71%"], ["vs last year", "+9%"]] } },
    ],
  };
  // office, and every other staff role
  return {
    title: "Office assistant",
    turns: [
      { user: "Here is the new admissions sheet. Add them to " + sec + ".", file: { name: "Admissions 2027.xlsx", kind: "xlsx", size: "38 KB" },
        notes: ["Reading Admissions 2027.xlsx, 45 rows", "Checking names, dates of birth, sections and phones"],
        reply: "Added 42 students to " + sec + " with roll numbers 41 to 82. 3 rows need a parent's phone number before they can get the welcome message.",
        card: { kind: "table", title: "Preview, first rows", head: ["Name", "Adm. no", "Phone"], rows: [["Aarav Sharma", "2027/001", "98290 01371"], ["Diya Agarwal", "2027/002", "98290 02742"], ["Kabir Mehta", "2027/003", "!Missing"], ["Ananya Joshi", "2027/004", "98290 05484"]], foot: "42 added, 3 waiting for a phone number" },
        links: [{ label: "Students", href: "/dashboard/students" }, { label: "Data import", href: "/dashboard/settings/import" }] },
      { user: "Send the parents of the 42 a welcome message with the login steps.",
        notes: ["Drafting in English and Hindi"],
        reply: "The welcome message is drafted in English and Hindi. It goes on WhatsApp and email when you press send.",
        card: { kind: "draft", title: "Welcome message", items: ["Welcome to " + (c.place ?? "our institution") + "!", "Sign in at the CampusTwin app with your phone number.", "Fees, attendance and notices are all in one place."] },
        links: [{ label: "Announcements", href: "/dashboard/announcements" }] },
      { user: "How many fee dues are pending this month?",
        reply: "Rs 9.8 lakh is pending from 236 students. 61 are more than 15 days late; I can send them a polite reminder.",
        card: { kind: "stats", title: "This month", items: [["Pending", "Rs 9.8 lakh"], ["Students", "236"], ["Over 15 days", "61"]] },
        links: [{ label: "Fees", href: "/dashboard/fees" }] },
    ],
  };
}
