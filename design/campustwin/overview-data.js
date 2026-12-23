/* Sample data for the student Overview designs (overview-cred, overview-schoolhub). One source, so every figure agrees.
   Sample moment: Wednesday 16 December 2026, 11:00 am. */
window.OV = {
  student: { name: "Harsh Pandey", first: "Harsh", group: "BTCSE Year 4-A", roll: "8", semester: 7, session: "2026–27" },
  university: "Vidyanidhi University, Jaipur Campus",
  today: { y: 2026, m: 12, d: 16 },
  now: 2,
  day: [
    { at: "9:00",  short: "Foundations",   name: "Foundations VII",     room: "Room 109",  by: "Dr. Anil Mehta",     mood: "fresh",    line: "An early start, and you made it." },
    { at: "9:55",  short: "Cloud",         name: "Cloud Computing",     room: "Room 214",  by: "Dr. Ritu Saxena",    mood: "fresh",    line: "Second class, still smiling." },
    { at: "10:50", short: "Communication", name: "Communication VII",   room: "Room 112",  by: "Prof. Meera Joshi",  mood: "focused",  line: "Morning, Harsh. One more after this, then lunch.", left: "45 min left" },
    { at: "11:45", short: "Data Mining",   name: "Data Mining",         room: "Room 210",  by: "Dr. Sanjay Rathore", mood: "meh",      line: "The last one before lunch. Hang in there." },
    { at: "12:40", short: "Lunch",         name: "Lunch",               room: "40 minutes", by: "",                  mood: "recharge", line: "Phone down, plate full." },
    { at: "1:20",  short: "Project",       name: "Project Phase I",     room: "Lab 4",     by: "Dr. Kavita Nair",    mood: "tired",    line: "Lunch says nap. Attendance says go.", need: true },
    { at: "2:15",  short: "Foundations",   name: "Foundations VII",     room: "Room 109",  by: "Dr. Anil Mehta",     mood: "tired",    line: "Foundations again. Coffee first." },
    { at: "3:10",  short: "Cloud",         name: "Cloud Computing",     room: "Room 214",  by: "Dr. Ritu Saxena",    mood: "meh",      line: "Nearly there." },
    { at: "4:05",  short: "Laboratory",    name: "Laboratory VII",      room: "Lab 2",     by: "Dr. Anil Mehta",     mood: "done",     line: "Last one. The evening is yours." }
  ],
  attendance: { percent: 88, present: 225, absent: 29, leave: 2, total: 256, minimum: 75, short: { subject: "Project Phase I", next: 4, first: "1:20" } },
  /* the six scores average exactly 72 */
  results: { average: 72, grade: "B2", sgpa: "7.0", subjects: [
    { name: "Foundations of Computer Science VII", short: "Foundations", score: 75 },
    { name: "Laboratory VII", short: "Laboratory", score: 65 },
    { name: "Professional Communication VII", short: "Communication", score: 70 },
    { name: "Data Mining and Warehousing", short: "Data Mining", score: 78 },
    { name: "Cloud Computing", short: "Cloud", score: 81 },
    { name: "Project Phase I", short: "Project", score: 63 } ] },
  assignments: { due: "Sunday", date: "20 December", time: "11:59 pm", list: [
    { subject: "Foundations VII", title: "Assignment 3", ask: "Compare two scheduling algorithms on the given trace. Four pages at most.", state: "Draft saved" },
    { subject: "Laboratory VII", title: "Assignment 3", ask: "Record of experiments 9 to 12 with outputs and your observations.", state: "Not started" },
    { subject: "Communication VII", title: "Assignment 3", ask: "A one-page project proposal, written for a reader outside your field.", state: "Not started" } ] },
  fees: { due: "₹0" },
  exam: { days: 19, date: "Monday, 4 January" },
  notices: [
    { title: "Exam hall change for the Laboratory VII practical", from: "Exam office", orb: "exam", date: "Yesterday", tag: "Urgent", body: "The practical moves from Lab 2 to Lab 4. Check the revised schedule before you go." },
    { title: "Sports day: ground map and house banners", from: "Rohit Meena", person: true, date: "Today", body: "Ground map, house banners and the relay route for tomorrow." },
    { title: "Examination timetable published", from: "Exam office", orb: "exam", date: "14 Dec", body: "The end-semester timetable and hall tickets are out. Report clashes by 16 December." },
    { title: "Library open till 8 pm during examinations", from: "Central library", orb: "library", date: "13 Dec", body: "Open till 8 pm on working days until the exams end." }
  ]
};
