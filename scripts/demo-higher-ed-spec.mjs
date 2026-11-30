// Who each demo login is (used by demo-higher-ed.mjs and demo-higher-ed-remove.mjs).
// staffId = an existing sample staff member (so the dashboard has real data);
// newStaff = a person the script creates (leadership posts with no sample holder).
// `keep` marks positions the sample person already held, which removal leaves alone.
const WB = 14, WBU = 2, MER = 11;
const w = (l) => `${l}@westbridge.kv.demo`, m = (l) => `${l}@meridian.kv.demo`;
const staff = (school, email, staffId, positions = [], university = null) => ({ kind: "staff", school, email, staffId, positions, university });
const newStaff = (school, email, name, role, positions = [], university = null) => ({ kind: "staff", school, email, newStaff: { name, role }, positions, university });

export const SPECS = [
  // ---- Demo School (snm) ----
  newStaff(1, "management@kv.demo", "Mr. Alok Verma", "management"),
  staff(1, "teacher@kv.demo", 29),
  // runs transport only (0257): schools tick staff.transport_head; colleges/universities hold the "Transport Manager" position
  { ...newStaff(1, "transport@kv.demo", "Mr. Dinesh Parmar", "transport"), flags: { transport_head: true } },
  // the school nurse (0260): non-teaching staff with the nurse tick; keeps medical records, runs the health room
  { ...newStaff(1, "nurse@kv.demo", "Ms. Kavita Rao", "support"), flags: { medical_officer: true } },
  // the ERP coordinator (0263): non-teaching staff with the coordinator tick; runs the setup (logins, records, classes, allotments)
  { ...newStaff(1, "erp@kv.demo", "Ms. Ritu Malhotra", "support"), flags: { erp_coordinator: true } },

  // ---- Westbridge University, North Campus ----
  newStaff(WB, w("chancellor"), "Prof. Raghav Menon", "management", [{ title: "Chancellor" }], WBU),
  newStaff(WB, w("vc"), "Prof. Meenakshi Iyer", "principal", [{ title: "Vice Chancellor" }], WBU),
  newStaff(WB, w("provc"), "Dr. Sanjay Kulkarni", "principal", [{ title: "Pro Vice Chancellor" }], WBU),
  staff(WB, w("director"), 316, [{ title: "Director", keep: true }]),
  staff(WB, w("registrar"), 318, [{ title: "Registrar" }], WBU),
  newStaff(WB, w("finance"), "Mr. Vikram Sethi", "support", [{ title: "Finance Officer" }], WBU),
  staff(WB, w("office"), 317, [{ title: "Office Assistant" }]),
  newStaff(WB, w("admissions"), "Ms. Pooja Nair", "office", [{ title: "Admissions Officer" }]),
  newStaff(WB, w("coe"), "Dr. Nandini Rao", "support", [{ title: "Controller of Examinations" }], WBU),
  newStaff(WB, w("dycoe"), "Mr. Prakash Joshi", "support", [{ title: "Deputy Controller of Examinations" }]),
  newStaff(WB, w("examsupt"), "Ms. Rekha Saini", "support", [{ title: "Exam Section Superintendent" }]),
  newStaff(WB, w("confidential"), "Mr. Ashok Bhatt", "support", [{ title: "Confidential Officer" }]),
  staff(WB, w("examiner"), 330, [{ title: "Examiner" }]),
  staff(WB, w("moderator"), 329, [{ title: "Moderator" }]),
  staff(WB, w("chiefsupt"), 328, [{ title: "Chief Superintendent (Exams)" }]),
  staff(WB, w("invigilator"), 327, [{ title: "Invigilator" }]),
  newStaff(WB, w("reval"), "Ms. Leena Kapoor", "support", [{ title: "Revaluation Officer" }]),
  staff(WB, w("deanacad"), 324, [{ title: "Dean (Academics)" }]),
  staff(WB, w("dean"), 319, [{ title: "Dean", keep: true }]),
  staff(WB, w("hod"), 320, [{ title: "Head of Department", keep: true }]),
  staff(WB, w("progcoord"), 325, [{ title: "Programme Coordinator", programme: 1 }]),
  staff(WB, w("professor"), 322, [{ title: "Professor", department: 5 }]),
  staff(WB, w("classadvisor"), 323, [{ title: "Class Advisor" }]),
  staff(WB, w("mentor"), 321, [{ title: "Mentor" }]),
  staff(WB, w("classteacher"), 332),
  newStaff(WB, w("deanstudents"), "Dr. Farhan Qureshi", "support", [{ title: "Dean of Students" }]),
  newStaff(WB, w("warden"), "Mr. Bhupendra Rathore", "support", [{ title: "Warden" }]),
  newStaff(WB, w("librarian"), "Ms. Sunita Mathur", "support", [{ title: "Librarian" }]),
  newStaff(WB, w("transport"), "Mr. Arjun Shekhawat", "transport", [{ title: "Transport Manager" }]),
  newStaff(WB, w("erp"), "Mr. Karan Mehta", "support", [{ title: "ERP Coordinator" }]),
  { kind: "student", school: WB, email: w("student"), studentId: 3736 },
  { kind: "guardian", school: WB, email: w("parent"), guardianId: 3501 },

  // ---- Meridian Institute of Technology ----
  newStaff(MER, m("chairman"), "Mr. Harish Agarwal", "management", [{ title: "Chairman" }]),
  staff(MER, m("principal"), 249, [{ title: "Principal", keep: true }]),
  staff(MER, m("viceprincipal"), 255, [{ title: "Vice Principal" }]),
  staff(MER, m("officesupt"), 250, [{ title: "Office Superintendent" }]),
  newStaff(MER, m("accounts"), "Mr. Naveen Rao", "support", [{ title: "Accounts Officer" }]),
  staff(MER, m("office"), 251, [{ title: "Office Assistant" }]),
  newStaff(MER, m("admissions"), "Ms. Kavya Reddy", "office", [{ title: "Admissions Officer" }]),
  newStaff(MER, m("coe"), "Dr. Shalini Murthy", "support", [{ title: "Controller of Examinations" }]),
  newStaff(MER, m("dycoe"), "Mr. Ramesh Gowda", "support", [{ title: "Deputy Controller of Examinations" }]),
  newStaff(MER, m("examsupt"), "Ms. Deepa Shenoy", "support", [{ title: "Exam Section Superintendent" }]),
  newStaff(MER, m("confidential"), "Mr. Kiran Patil", "support", [{ title: "Confidential Officer" }]),
  staff(MER, m("examiner"), 278, [{ title: "Examiner" }]),
  staff(MER, m("moderator"), 277, [{ title: "Moderator" }]),
  staff(MER, m("chiefsupt"), 276, [{ title: "Chief Superintendent (Exams)" }]),
  staff(MER, m("invigilator"), 275, [{ title: "Invigilator" }]),
  newStaff(MER, m("reval"), "Ms. Anita Desai", "support", [{ title: "Revaluation Officer" }]),
  staff(MER, m("dean"), 252, [{ title: "Dean", keep: true }]),
  staff(MER, m("hod"), 253, [{ title: "Head of Department", keep: true }]),
  staff(MER, m("progcoord"), 257, [{ title: "Programme Coordinator", programme: 25 }]),
  staff(MER, m("professor"), 256, [{ title: "Professor", department: 29 }]),
  staff(MER, m("classadvisor"), 258, [{ title: "Class Advisor" }]),
  staff(MER, m("mentor"), 261, [{ title: "Mentor" }]),
  staff(MER, m("classteacher"), 271),
  newStaff(MER, m("deanstudents"), "Dr. Mehak Yadav", "support", [{ title: "Dean of Students" }]),
  newStaff(MER, m("warden"), "Mr. Suresh Naik", "support", [{ title: "Warden" }]),
  newStaff(MER, m("librarian"), "Ms. Lakshmi Iyer", "support", [{ title: "Librarian" }]),
  newStaff(MER, m("transport"), "Mr. Girish Hegde", "transport", [{ title: "Transport Manager" }]),
  newStaff(MER, m("erp"), "Ms. Anjali Rao", "support", [{ title: "ERP Coordinator" }]),
  // the IQAC coordinator (0270): NAAC / NBA / NIRF data and outcome-based education
  newStaff(MER, m("iqac"), "Dr. Kavya Menon", "support", [{ title: "IQAC Coordinator" }]),
  { kind: "student", school: MER, email: m("student"), studentId: 3108 },
  { kind: "guardian", school: MER, email: m("parent"), guardianId: 2873 },
];

// Modules the demo needs switched on at these institutions.
// (a campus follows its university, so Westbridge is switched on at university level)
export const MODULES_ON = [{ university: WBU, modules: ["transport", "hostel"] }, { school: MER, modules: ["transport", "hostel"] }];

export const HOSTELS = [
  // rooms "<prefix>101".., two beds each; `students` are allotted in order; `out` are on an outing now (the last one late)
  { school: WB, name: "North Campus Hostel", kind: "mixed", wardenEmail: w("warden"), rooms: 10, prefix: "N-",
    students: [3746, 3747, 3748, 3749, 3750, 3751, 3752, 3753, 3754, 3755, 3756, 3757, 3758, 3759, 3760], out: [3753, 3754] },
  { school: MER, name: "Meridian Hostel", kind: "mixed", wardenEmail: m("warden"), rooms: 10, prefix: "M-",
    students: [3116, 3117, 3118, 3119, 3120, 3121, 3122, 3123, 3124, 3125, 3126, 3127, 3128, 3129, 3130], out: [3121, 3122] },
];

export const MENTEES = [
  { school: WB, staffId: 321, students: [3734, 3735, 3736, 3737, 3738] },
  { school: MER, staffId: 261, students: [3107, 3108, 3109, 3110, 3111] },
];

export const TALK_POSTS = [
  { slug: "westbridge-north", email: w("student"), category: 16, campuses: [14], tags: ["study-group", "data-structures"],
    title: "Study group for the Data Structures mid-sem?", body: "A few of us from Section A are meeting in the library on Thursday at 4 pm to go through trees and graphs. Anyone from other sections is welcome." },
  { slug: "westbridge-north", email: w("professor"), category: 17, campuses: [14], tags: ["labs"],
    title: "Extra lab hours this week", body: "The programming lab will stay open till 7 pm on Wednesday and Friday for anyone who wants to finish their assignment before the deadline." },
  { slug: "westbridge-north", email: w("deanstudents"), category: 20, campuses: [14, 15, 16], tags: ["techfest", "volunteers"],
    title: "Inter-campus tech fest: volunteers needed", body: "The tech fest is on 14 and 15 December at the City Campus. We need volunteers from every campus for registration, stage and hospitality. Reply here with your name and campus." },
  { slug: "westbridge-north", email: w("student"), category: 21, campuses: [14, 15], tags: ["certificates"],
    title: "How do I get a bonafide certificate?", body: "I need one for a scholarship form. Do I ask the office or apply online somewhere?" },
  { slug: "meridian", email: m("student"), category: 2, campuses: [], tags: ["drafting"],
    title: "Anyone selling a second-hand drafting kit?", body: "First year here, looking for a drafter and mini-drafter for Engineering Graphics." },
  { slug: "meridian", email: m("professor"), category: 4, campuses: [], tags: ["placements", "interviews"],
    title: "Mock interviews for final years on Friday", body: "The department is running mock technical interviews on Friday from 10 am in Seminar Hall 2. Bring your resume." },
  { slug: "meridian", email: m("hod"), category: 3, campuses: [], tags: ["syllabus"],
    title: "Revised syllabus for Machine Design is up", body: "Unit 4 now covers gears in more depth. The updated syllabus is in the course resources." },
];

// Transport (owner asked 29 Nov 2026): a small bus network per institution so the whole
// transport module can be tried — buses, routes with stops near the campus, crew, riders,
// a route fee, and a few finished trips. `login` marks the crew member who gets a demo login.
const crew = (name, role, email = null) => ({ name, role, email });
export const TRANSPORT = [
  {
    school: WB, year: 12, place: "Jaipur",
    buses: [
      { code: "WB-BUS-01", reg: "RJ 14 PB 2101", capacity: 40, driver: crew("Mr. Ramesh Saini", "driver", w("driver1")), conductor: crew("Mr. Kailash Meena", "conductor", w("conductor")) },
      { code: "WB-BUS-02", reg: "RJ 14 PB 2102", capacity: 40, driver: crew("Mr. Suresh Gurjar", "driver", w("driver2")), conductor: crew("Mr. Mahesh Jangid", "conductor", w("conductor2")) },
      { code: "WB-BUS-03", reg: "RJ 14 PB 2103", capacity: 32, spare: true },
    ],
    routes: [
      { code: "N1", name: "Malviya Nagar — Jagatpura", fee: 18000, bus: "WB-BUS-01", stops: [
        ["Malviya Nagar Sector 7", 26.8531, 75.8122, "07:10", "16:20"], ["Gaurav Tower", 26.8543, 75.8061, "07:18", "16:12"],
        ["Jawahar Circle", 26.8418, 75.8017, "07:26", "16:04"], ["Jagatpura Phatak", 26.8273, 75.8441, "07:36", "15:54"],
        ["North Campus Gate", 26.8165, 75.8606, "07:50", "15:40"]] },
      { code: "N2", name: "Vaishali Nagar — Mansarovar", fee: 20000, bus: "WB-BUS-02", stops: [
        ["Vaishali Nagar Amrapali Circle", 26.9115, 75.7429, "07:00", "16:30"], ["Queens Road", 26.8993, 75.7537, "07:10", "16:20"],
        ["Mansarovar Metro", 26.8794, 75.7488, "07:20", "16:10"], ["Tonk Phatak", 26.8770, 75.8013, "07:32", "15:58"],
        ["North Campus Gate", 26.8165, 75.8606, "07:50", "15:40"]] },
    ],
    riders: { N1: [3733, 3734, 3735, 3736, 3737, 3738, 3739, 3740, 3741, 3742], N2: [3743, 3744, 3745, 3746, 3747, 3748, 3749, 3750, 3751, 3752] },
  },
  {
    school: MER, year: 10, place: "Bengaluru",
    buses: [
      { code: "MIT-BUS-01", reg: "KA 01 MG 4401", capacity: 45, driver: crew("Mr. Manjunath Gowda", "driver", m("driver1")), conductor: crew("Mr. Ravi Kumar", "conductor", m("conductor")) },
      { code: "MIT-BUS-02", reg: "KA 01 MG 4402", capacity: 45, driver: crew("Mr. Shivanna B", "driver", m("driver2")), conductor: crew("Mr. Prakash Naik", "conductor", m("conductor2")) },
    ],
    routes: [
      { code: "M1", name: "Jayanagar — BTM Layout", fee: 22000, bus: "MIT-BUS-01", stops: [
        ["Jayanagar 4th Block", 12.9250, 77.5838, "07:15", "16:30"], ["South End Circle", 12.9365, 77.5800, "07:23", "16:22"],
        ["BTM Layout 2nd Stage", 12.9166, 77.6101, "07:35", "16:10"], ["Silk Board", 12.9177, 77.6233, "07:45", "16:00"],
        ["Meridian Main Gate", 12.9352, 77.6245, "07:58", "15:45"]] },
      { code: "M2", name: "Indiranagar — Koramangala", fee: 22000, bus: "MIT-BUS-02", stops: [
        ["Indiranagar 100 Ft Road", 12.9719, 77.6412, "07:10", "16:35"], ["Domlur Flyover", 12.9610, 77.6387, "07:20", "16:25"],
        ["Ejipura Signal", 12.9447, 77.6260, "07:32", "16:12"], ["Koramangala 5th Block", 12.9352, 77.6146, "07:42", "16:02"],
        ["Meridian Main Gate", 12.9352, 77.6245, "07:58", "15:45"]] },
    ],
    riders: { M1: [3107, 3108, 3109, 3110, 3111, 3112, 3113, 3114, 3115, 3116], M2: [3117, 3118, 3119, 3120, 3121, 3122, 3123, 3124, 3125, 3126] },
  },
];
