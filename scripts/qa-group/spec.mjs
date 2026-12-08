// QA group: what is built. Deterministic (same names, numbers and emails on every run), so the builder can be re-run.
// One customer (institution account) with 3 schools, 2 colleges and 1 university of 3 campuses; 100 students per campus in
// sections of 10. Every name ends in "(QA)", every slug starts with "qa-", every login is on a .test address (RFC 2606: it
// can never reach a real mailbox), except the owner's own logins on VNU Jaipur (owner.mjs).

import { applyOwner } from "./owner.mjs";

export const MAIL = "qa.campustwin.test";
export const GROUP = {
  name: "Vidyanidhi Education Group (QA)",
  key: "vidyanidhi-group",
  state: "Rajasthan",
  stateCode: "08",
  office: `office@vidyanidhi-group.${MAIL}`,
  // head office people: personal HR logins only (their office work goes through the group office login)
  headOffice: [
    { code: "HO-001", name: "Raghav Mathur", designation: "Group Chief Executive", gender: "male" },
    { code: "HO-002", name: "Sunita Agarwal", designation: "Group Finance Controller", gender: "female" },
    { code: "HO-003", name: "Deepak Saxena", designation: "Group HR Manager", gender: "male" },
  ],
};

// edition: school | college | campus (a university campus)
export const UNIVERSITY = { slug: "qa-vidyanidhi-university", name: "Vidyanidhi University (QA)", short: "VNU" };
export const CAMPUSES = [
  { slug: "qa-vps-jaipur", name: "Vidyanidhi Public School, Jaipur (QA)", short: "VPS Jaipur", place: "Jaipur", edition: "school", adm: "VPSJ" },
  { slug: "qa-vps-ajmer", name: "Vidyanidhi Public School, Ajmer (QA)", short: "VPS Ajmer", place: "Ajmer", edition: "school", adm: "VPSA" },
  { slug: "qa-vps-kota", name: "Vidyanidhi Public School, Kota (QA)", short: "VPS Kota", place: "Kota", edition: "school", adm: "VPSK" },
  { slug: "qa-vcc-jaipur", name: "Vidyanidhi College of Commerce, Jaipur (QA)", short: "VCC Jaipur", place: "Jaipur", edition: "college", adm: "VCCJ",
    departments: [["COM", "Commerce"], ["MGT", "Management"]],
    programmes: [{ code: "BCOM", name: "Bachelor of Commerce", dept: "COM", years: 3 }, { code: "BBA", name: "Bachelor of Business Administration", dept: "MGT", years: 3 }] },
  { slug: "qa-vcs-udaipur", name: "Vidyanidhi College of Science, Udaipur (QA)", short: "VCS Udaipur", place: "Udaipur", edition: "college", adm: "VCSU",
    departments: [["CS", "Computer Science"], ["PHY", "Physics"]],
    programmes: [{ code: "BSCCS", name: "B.Sc. Computer Science", dept: "CS", years: 3 }, { code: "BSCPHY", name: "B.Sc. Physics", dept: "PHY", years: 3 }] },
  { slug: "qa-vnu-jaipur", name: "Vidyanidhi University, Jaipur Campus (QA)", short: "VNU Jaipur", place: "Jaipur", edition: "campus", adm: "VNUJ", main: true,
    departments: [["CSE", "Computer Science and Engineering"], ["MBA", "Management Studies"]],
    programmes: [{ code: "BTCSE", name: "B.Tech. Computer Science and Engineering", dept: "CSE", years: 4 }, { code: "MBA", name: "Master of Business Administration", dept: "MBA", years: 2, level: "pg" }] },
  { slug: "qa-vnu-jodhpur", name: "Vidyanidhi University, Jodhpur Campus (QA)", short: "VNU Jodhpur", place: "Jodhpur", edition: "campus", adm: "VNUD",
    departments: [["ECE", "Electronics and Communication"], ["MGT", "Management"]],
    programmes: [{ code: "BTECE", name: "B.Tech. Electronics and Communication", dept: "ECE", years: 4 }, { code: "BBA", name: "Bachelor of Business Administration", dept: "MGT", years: 3 }] },
  { slug: "qa-vnu-bikaner", name: "Vidyanidhi University, Bikaner Campus (QA)", short: "VNU Bikaner", place: "Bikaner", edition: "campus", adm: "VNUB",
    departments: [["AGR", "Agriculture"], ["CA", "Computer Applications"]],
    programmes: [{ code: "BSCAG", name: "B.Sc. (Hons.) Agriculture", dept: "AGR", years: 4 }, { code: "BCA", name: "Bachelor of Computer Applications", dept: "CA", years: 3 }] },
];
export const higherEd = (c) => c.edition !== "school";
export const domainOf = (c) => `${c.slug}.${MAIL}`;
export const officeOf = (c) => `office@${domainOf(c)}`;

// --------------------------------------------------------------------------- names
const MALE = ["Aarav", "Vivaan", "Aditya", "Arjun", "Sai", "Reyansh", "Krishna", "Ishaan", "Rohan", "Kabir", "Ayaan", "Dhruv", "Harsh", "Yash", "Pranav",
  "Nikhil", "Rahul", "Siddharth", "Varun", "Karan", "Manish", "Abhishek", "Anirudh", "Tejas", "Kunal", "Rajat", "Mohit", "Gaurav", "Vikram", "Lakshya"];
const FEMALE = ["Aadhya", "Ananya", "Diya", "Pari", "Saanvi", "Myra", "Ira", "Kavya", "Riya", "Isha", "Meera", "Nisha", "Pooja", "Sneha", "Tanvi",
  "Shreya", "Kritika", "Neha", "Priya", "Aditi", "Bhavna", "Divya", "Garima", "Jyoti", "Komal", "Lavanya", "Mansi", "Nandini", "Radhika", "Swati"];
const SUR = ["Sharma", "Verma", "Gupta", "Agarwal", "Jain", "Mehta", "Choudhary", "Rathore", "Shekhawat", "Joshi", "Purohit", "Vyas", "Saini", "Meena",
  "Bhati", "Chauhan", "Singhal", "Kumawat", "Mathur", "Khandelwal", "Goyal", "Bansal", "Tiwari", "Pandey", "Mishra", "Yadav", "Rajput", "Soni", "Parihar", "Gehlot"];

// mulberry32: a small seeded generator, so every run makes the same people
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (s) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
const pick = (r, xs) => xs[Math.floor(r() * xs.length)];
const local = (first, last) => `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, "");
const phone = (r) => `9${String(Math.floor(r() * 1e9)).padStart(9, "0")}`;

// --------------------------------------------------------------------------- one campus
const SCHOOL_CLASSES = [["VI", 6], ["VII", 7], ["VIII", 8], ["IX", 9], ["X", 10]];
const SCHOOL_SUBJECTS = [["ENG", "English"], ["HIN", "Hindi"], ["MAT", "Mathematics"], ["SCI", "Science"], ["SST", "Social Science"], ["CSC", "Computer Science"]];

export function buildCampus(c) {
  const r = rng(hash(c.slug));
  const used = new Set();
  const person = (gender, surname) => {
    for (;;) {
      const g = gender ?? (r() < 0.5 ? "male" : "female");
      const first = pick(r, g === "male" ? MALE : FEMALE);
      const last = surname ?? pick(r, SUR);
      if (used.has(`${first} ${last}`)) { if (surname) return { first, last: `${last}`, name: `${first} ${last}`, gender: g, dup: true }; continue; }
      used.add(`${first} ${last}`);
      return { first, last, name: `${first} ${last}`, gender: g };
    }
  };
  const emails = new Set();
  const mail = (p) => {
    let base = local(p.first, p.last), e = `${base}@${domainOf(c)}`, n = 2;
    while (emails.has(e)) e = `${base}${n++}@${domainOf(c)}`;
    emails.add(e);
    return e;
  };
  emails.add(officeOf(c));

  // ---- sections: 10 per campus
  let classes;
  if (!higherEd(c)) {
    classes = SCHOOL_CLASSES.map(([name, level]) => ({ name, level, sections: ["A", "B"] }));
  } else {
    const pairs = [];
    for (let y = 1; y <= Math.max(...c.programmes.map((p) => p.years)); y++)
      for (const p of c.programmes) if (y <= p.years) pairs.push({ prog: p.code, year: y });
    pairs.forEach((p) => (p.sections = ["A"]));
    let total = pairs.length;
    for (let i = 0; total < 10; i = (i + 1) % pairs.length) { if (pairs[i].sections.length < 2) { pairs[i].sections.push("B"); total++; } }
    const ordered = c.programmes.flatMap((p) => pairs.filter((x) => x.prog === p.code).sort((a, b) => a.year - b.year));
    classes = ordered.map((x, i) => ({ name: `${x.prog} Year ${x.year}`, level: i + 1, programme: x.prog, year: x.year, sections: x.sections }));
  }
  const sections = classes.flatMap((k) => k.sections.map((s) => ({ class: k.name, section: s, level: k.level, year: k.year })));

  // ---- staff
  const staff = [];
  const add = (o) => { staff.push({ code: `${c.adm}-E${String(staff.length + 1).padStart(3, "0")}`, ...o }); return staff[staff.length - 1]; };
  const head = person();
  const headTitle = c.edition === "school" ? "Principal" : c.edition === "college" ? "Principal" : "Director";
  add({ ...head, role: "principal", designation: headTitle, email: mail(head), ct: true, position: null });
  if (c.edition === "campus" && c.main) {
    const vc = person(); add({ ...vc, role: "management", designation: "Vice-Chancellor", email: mail(vc), ct: true, position: "governing", central: true });
    const reg = person(); add({ ...reg, role: "management", designation: "Registrar", email: mail(reg), ct: true, position: "registrar", central: true });
  }
  const subjects = higherEd(c) ? null : SCHOOL_SUBJECTS;
  const depts = higherEd(c) ? c.departments.map(([d]) => d) : null;
  for (let i = 0; i < 10; i++) {
    const p = person();
    const s = {
      ...p, role: "subject_teacher", email: mail(p), ct: true,
      designation: higherEd(c) ? (i < 2 ? "Professor and Head" : i < 5 ? "Associate Professor" : "Assistant Professor") : (i < 3 ? "PGT" : "TGT"),
      subject: subjects ? subjects[i % subjects.length][0] : null,
      department: depts ? depts[i % depts.length] : null,
      position: higherEd(c) ? (i < 2 ? "dept_head" : "faculty") : null,
      classTeacherOf: !higherEd(c) ? sections[i] : null,
      advisorOf: higherEd(c) ? sections[i] : null,
    };
    add(s);
  }
  // non-teaching: on the CampusTwin staff list (no email, no CampusTwin login); personal HR login only
  const support = higherEd(c)
    ? [["Accountant", "support"], ["Librarian", "support"], ["Store Keeper", "support"], [c.edition === "campus" ? "Hostel Warden" : "Lab Assistant", "support"], ["Training and Placement Officer", "support"]]
    : [["Accountant", "support"], ["Librarian", "support"], ["Store Keeper", "support"], ["Transport In-charge", "transport"], ["Lab Assistant", "support"]];
  for (const [designation, role] of support) { const p = person(); add({ ...p, role, designation, email: mail(p), ct: false }); }

  // ---- students: 10 per section; schools: a parent per student, some brothers and sisters share one
  const students = [];
  const guardians = [];
  let n = 0;
  const yearNow = 2026;
  for (const sec of sections) {
    for (let k = 0; k < 10; k++) {
      n++;
      const sibling = !higherEd(c) && students.length > 0 && n % 9 === 0 && !students[students.length - 1].siblingOf;
      const prev = students[students.length - 1];
      const p = sibling ? person(null, prev.last) : person();
      const age = higherEd(c) ? 17 + (sec.year ?? 1) : 5 + sec.level;
      const st = {
        adm: `${c.adm}/${yearNow - (higherEd(c) ? (sec.year ?? 1) - 1 : 0)}/${String(n).padStart(4, "0")}`,
        name: p.name, first: p.first, last: p.last, gender: p.gender,
        dob: `${yearNow - age}-${String(1 + Math.floor(r() * 12)).padStart(2, "0")}-${String(1 + Math.floor(r() * 28)).padStart(2, "0")}`,
        class: sec.class, section: sec.section, roll: k + 1, email: mail(p), phone: higherEd(c) ? phone(r) : null,
        siblingOf: sibling ? prev.adm : null,
      };
      students.push(st);
      // parent: schools get a login; colleges/universities keep the contact only (no parent login)
      if (sibling) {
        const g = guardians.find((x) => x.students.includes(prev.adm));
        g.students.push(st.adm);
      } else {
        const father = r() < 0.7;
        const gp = person(father ? "male" : "female", p.last);
        guardians.push({ name: gp.name, first: gp.first, last: gp.last, relation: father ? "Father" : "Mother", phone: phone(r),
          email: higherEd(c) ? null : mail({ first: gp.first, last: gp.last }), students: [st.adm] });
      }
    }
  }
  return { ...c, office: officeOf(c), classes, sections, subjects, staff, students, guardians };
}

export function buildAll() {
  // VNU Jaipur carries the owner's own logins where they took over QA people (owner.mjs; only with the local email file)
  return { group: GROUP, university: UNIVERSITY, campuses: CAMPUSES.map((c) => applyOwner(buildCampus(c))) };
}
