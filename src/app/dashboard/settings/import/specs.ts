// Data import: what each kind of file holds, the words people use for its columns, and presets for files exported from other
// systems. Plain rules only (no database), shared by the import screen and its server action.
//
// Presets for Fedena, Camu and Entab/CampusCare are column-name aliases put together from those products' public documents and
// help pages. They are a starting point: verify with a real export file before a school's go-live.

export type Kind =
  | "students" | "staff" | "classes" | "programmes" | "subjects" | "courses" | "fee_heads" | "opening_balances"
  | "marks" | "results" | "library" | "hostel_rooms" | "hostel_allocations" | "routes" | "riders";

export type Col = { key: string; label: string; required?: boolean; aliases: string[]; example: string };
export type KindSpec = {
  kind: Kind;
  title: string;
  what: string;
  /** "school" = schools only, "higher" = colleges and universities only */
  edition?: "school" | "higher";
  /** existing importer reused for the writes (students, staff, library); the rest go to public.ct_import */
  existing?: boolean;
  maxRows: number;
  columns: Col[];
  notes: string[];
};

const c = (key: string, label: string, aliases: string[], example: string, required = false): Col => ({ key, label, aliases, example, required });

// Student columns match the existing student upload (students/manage/rules.ts TEMPLATE_HEADERS) one to one.
export const SPECS: KindSpec[] = [
  { kind: "students", title: "Students with parents", existing: true, maxRows: 2000,
    what: "One row per student, with the main parent. Students already on file (same admission no) are updated.",
    notes: ["Gender is needed for every row: Male, Female, Other or Prefer not to say (M and F work too).", "Class-section like VIII-A. If your file has Class and Section in two columns, they are joined for you.", "Blank cells never wipe what is already saved."],
    columns: [
      c("fullName", "Full name", ["fullname", "name", "studentname", "nameofstudent", "student"], "Aarav Sharma", true),
      c("admissionNo", "Admission no", ["admissionno", "admissionnumber", "admno", "admissionnum", "admission", "srno", "scholarno", "enrollmentno", "enrolmentno"], "KV250201", true),
      c("dob", "Date of birth", ["dateofbirth", "dob", "birthdate", "birthday"], "15/08/2015"),
      c("gender", "Gender", ["gender", "sex"], "Male", true),
      c("section", "Class-section", ["classsection", "classandsection", "classsec"], "VIII-A", true),
      c("rollNo", "Roll no", ["rollno", "roll", "rollnumber"], "12"),
      c("parentName", "Parent name", ["parentname", "guardianname", "fathername", "fathersname", "mothername", "mothersname", "parent", "guardian"], "Rakesh Sharma"),
      c("relation", "Relation", ["relation", "relationship", "relationwithstudent"], "Father"),
      c("phone", "Parent phone", ["parentphone", "parentmobile", "guardianphone", "phone", "mobile", "mobileno", "phoneno", "contact", "contactno"], "9876543210"),
      c("email", "Parent email", ["parentemail", "guardianemail", "email", "emailid", "mail"], "rakesh@example.com"),
      c("studentEmail", "Student email", ["studentemail", "studentemailid", "studentmail"], ""),
      c("studentPhone", "Student phone", ["studentphone", "studentmobile", "studentmobileno"], ""),
    ] },
  { kind: "staff", title: "Staff", existing: true, maxRows: 1000,
    what: "One row per staff member. Staff already on file (same employee code or email) are updated.",
    notes: ["Role in plain words: Teacher, Class teacher, Principal, Office, Driver or Conductor.", "Gender is needed for every row: Male, Female, Other or Prefer not to say (M and F work too)."],
    columns: [
      c("fullName", "Full name", ["fullname", "name", "staffname", "teachername", "employeename"], "Anita Sharma", true),
      c("gender", "Gender", ["gender", "sex"], "Female", true),
      c("role", "Role", ["role", "designation", "post", "stafftype"], "Teacher", true),
      c("employeeCode", "Employee code", ["employeecode", "empcode", "code", "employeeid", "staffid", "empno", "employeeno"], "T-014"),
      c("email", "Email", ["email", "emailaddress", "mail", "emailid"], "anita@example.com"),
      c("phone", "Phone", ["phone", "mobile", "phonenumber", "mobileno", "contact"], "9876543210"),
    ] },
  { kind: "classes", title: "Classes and sections", edition: "school", maxRows: 200,
    what: "One row per class, with its sections. Existing classes keep their level; missing sections are added.",
    notes: ["Level is the class's number (8 for VIII). Use 0, -1, -2 for pre-primary.", "Stage is worked out from the level when left blank."],
    columns: [
      c("class", "Class", ["class", "classname", "standard", "grade"], "VIII", true),
      c("level", "Level", ["level", "classno", "classnumber", "order"], "8", true),
      c("sections", "Sections", ["sections", "section", "divisions", "division"], "A, B, C"),
      c("stage", "Stage", ["stage", "nepstage"], ""),
    ] },
  { kind: "programmes", title: "Programmes and departments", edition: "higher", maxRows: 500,
    what: "One row per programme. A department code that does not exist yet is created when a department name is given.",
    notes: ["Level: Diploma, UG, PG or PhD. Regulation defaults to R2024."],
    columns: [
      c("code", "Code", ["code", "programmecode", "programcode", "coursecode"], "BTCSE", true),
      c("name", "Name", ["name", "programmename", "programname", "programme", "program"], "B.Tech Computer Science", true),
      c("level", "Level", ["level", "degreelevel"], "UG", true),
      c("years", "Years", ["years", "duration", "durationyears"], "4", true),
      c("semesters", "Semesters", ["semesters", "noofsemesters", "totalsemesters"], "8", true),
      c("intake", "Intake", ["intake", "seats", "sanctionedintake"], "120"),
      c("regulation", "Regulation", ["regulation", "scheme", "syllabusyear"], ""),
      c("department_code", "Department code", ["departmentcode", "deptcode"], "CSE"),
      c("department_name", "Department name", ["departmentname", "department", "dept"], "Computer Science and Engineering"),
    ] },
  { kind: "subjects", title: "Subjects", edition: "school", maxRows: 500,
    what: "One row per subject, with the classes that study it. Existing subjects (same code) keep their settings.",
    notes: ["Classes as a list: VI, VII, VIII."],
    columns: [
      c("code", "Code", ["code", "subjectcode"], "MATH", true),
      c("name", "Name", ["name", "subject", "subjectname"], "Mathematics", true),
      c("classes", "Classes", ["classes", "class", "forclasses"], "VI, VII, VIII"),
    ] },
  { kind: "courses", title: "Courses", edition: "higher", maxRows: 2000,
    what: "One row per course (paper). Existing courses (same code) are updated.",
    notes: ["Kind: Core, Elective, Lab, AEC, SEC, VAC or Project. L-T-P default to 3-0-0."],
    columns: [
      c("code", "Code", ["code", "coursecode", "papercode", "subjectcode"], "CSE201", true),
      c("name", "Name", ["name", "coursename", "papername", "subjectname", "title"], "Data Structures", true),
      c("credits", "Credits", ["credits", "credit"], "4", true),
      c("lecture", "Lecture hours", ["lecture", "l", "lecturehours"], "3"),
      c("tutorial", "Tutorial hours", ["tutorial", "t", "tutorialhours"], "1"),
      c("practical", "Practical hours", ["practical", "p", "practicalhours", "lab"], "0"),
      c("kind", "Kind", ["kind", "type", "coursetype", "category"], "Core"),
      c("department_code", "Department code", ["departmentcode", "deptcode", "department"], "CSE"),
    ] },
  { kind: "fee_heads", title: "Fee heads", maxRows: 200,
    what: "One row per fee head (Tuition, Transport, Lab...). Existing heads (same name) are updated.",
    notes: ["Charge: Split (across instalments) or Once (charged once a year)."],
    columns: [
      c("name", "Name", ["name", "feehead", "feename", "head", "particular", "particulars"], "Tuition fee", true),
      c("charge", "Charge", ["charge", "chargetype", "frequency"], "Split"),
      c("tuition", "Tuition", ["tuition", "istuition", "tuitionfee"], "Yes"),
    ] },
  { kind: "opening_balances", title: "Fee opening balances", maxRows: 2000,
    what: "Dues brought forward from your old system: one \"Opening balance\" invoice per student for this year. No payment or receipt is made.",
    notes: ["Running the same file again changes nothing. A changed amount updates the invoice only while nothing is paid on it."],
    columns: [
      c("admission_no", "Admission no", ["admissionno", "admno", "admissionnumber", "enrollmentno", "rollno", "regno"], "KV250201", true),
      c("amount", "Amount", ["amount", "balance", "due", "dueamount", "outstanding", "openingbalance", "pending", "pendingamount"], "4500", true),
      c("due_date", "Due date", ["duedate", "due", "lastdate"], "15/12/2026"),
      c("note", "Note", ["note", "remark", "remarks", "description"], ""),
    ] },
  { kind: "marks", title: "Past marks", edition: "school", maxRows: 2000,
    what: "Marks from earlier exams, one row per student per subject per exam. Saved as drafts; the principal releases them as usual.",
    notes: ["Write AB for absent. Academic year blank = the current year. Exam type blank = the first exam type set up."],
    columns: [
      c("admission_no", "Admission no", ["admissionno", "admno", "admissionnumber"], "KV250201", true),
      c("subject_code", "Subject code", ["subjectcode", "subject", "code"], "MATH", true),
      c("exam", "Exam", ["exam", "examname", "assessment", "test"], "Half yearly", true),
      c("max_marks", "Max marks", ["maxmarks", "maximummarks", "outof", "total", "fullmarks"], "80", true),
      c("marks", "Marks", ["marks", "marksobtained", "obtained", "score"], "67", true),
      c("exam_type", "Exam type code", ["examtype", "examtypecode", "type"], ""),
      c("exam_date", "Exam date", ["examdate", "date"], ""),
      c("academic_year", "Academic year", ["academicyear", "session", "year"], ""),
    ] },
  { kind: "results", title: "Past course results", edition: "higher", maxRows: 2000,
    what: "Grades of earlier semesters, one row per student per course. Shown to students as published results; SGPA and CGPA are not recalculated by the import.",
    notes: ["Term: odd, even or summer; tri1 to tri3 or qtr1 to qtr4 where the year has trimesters or quarters. The semester must already exist for that academic year.", "Attempt 2 or more is saved as a supplementary attempt."],
    columns: [
      c("admission_no", "Admission or registration no", ["admissionno", "admno", "registrationno", "regno", "universityregno", "enrollmentno", "rollno"], "MIT260001", true),
      c("course_code", "Course code", ["coursecode", "papercode", "subjectcode", "code"], "CSE101", true),
      c("academic_year", "Academic year", ["academicyear", "session", "year"], "2025-26", true),
      c("term", "Term", ["term", "semestertype", "oddeven"], "odd", true),
      c("grade", "Grade", ["grade", "lettergrade"], "A", true),
      c("grade_point", "Grade point", ["gradepoint", "point", "points", "gp"], "9", true),
      c("credits", "Credits", ["credits", "credit"], ""),
      c("passed", "Passed", ["passed", "result", "status"], ""),
      c("attempt", "Attempt", ["attempt", "attemptno"], ""),
      c("cia", "Internal marks", ["cia", "internal", "internalmarks", "ia"], ""),
      c("ese", "End exam marks", ["ese", "external", "externalmarks", "endsem", "see"], ""),
    ] },
  { kind: "library", title: "Library catalogue", existing: true, maxRows: 1000,
    what: "One row per title with its accession number. Accession numbers already in the catalogue are left as they are.",
    notes: ["Copies defaults to 1."],
    columns: [
      c("accessionNo", "Accession no", ["accessionno", "accno", "accessionnumber", "acc", "bookno"], "A-1001", true),
      c("title", "Title", ["title", "booktitle", "bookname", "name"], "Wings of Fire", true),
      c("author", "Author", ["author", "authors", "writer"], "A. P. J. Abdul Kalam", true),
      c("publisher", "Publisher", ["publisher", "publication"], "Universities Press"),
      c("isbn", "ISBN", ["isbn", "isbnno"], "9788173711466"),
      c("category", "Category", ["category", "subject", "classification", "genre"], "Biography", true),
      c("language", "Language", ["language", "lang"], "English"),
      c("shelf", "Shelf", ["shelf", "rack", "location", "shelfno", "rackno"], "B-3"),
      c("copies", "Copies", ["copies", "noofcopies", "quantity", "qty"], "2"),
    ] },
  { kind: "hostel_rooms", title: "Hostel rooms", maxRows: 2000,
    what: "One row per room. A hostel that does not exist yet is created.",
    notes: ["Hostel kind: Boys, Girls or Mixed (used for a new hostel only)."],
    columns: [
      c("hostel", "Hostel", ["hostel", "hostelname", "block", "building"], "Tagore House", true),
      c("hostel_kind", "Hostel kind", ["hostelkind", "hosteltype", "kind", "type"], "Boys"),
      c("room", "Room", ["room", "roomno", "roomnumber"], "101", true),
      c("beds", "Beds", ["beds", "capacity", "noofbeds", "seats"], "3", true),
      c("floor", "Floor", ["floor", "floorno"], "1"),
    ] },
  { kind: "hostel_allocations", title: "Hostel allocations", maxRows: 2000,
    what: "Who is in which bed. Nobody is moved: a student who already has another bed is listed as a problem.",
    notes: ["Import the rooms first."],
    columns: [
      c("admission_no", "Admission no", ["admissionno", "admno", "admissionnumber", "regno"], "KV250201", true),
      c("hostel", "Hostel", ["hostel", "hostelname"], "Tagore House", true),
      c("room", "Room", ["room", "roomno"], "101", true),
      c("bed", "Bed", ["bed", "bedno", "bednumber"], "2", true),
      c("from_date", "From date", ["fromdate", "from", "allottedon", "date"], ""),
    ] },
  { kind: "routes", title: "Bus routes and stops", maxRows: 2000,
    what: "One row per stop. Route name and fee can be on the route's first row only.",
    notes: ["Latitude and longitude are needed for live bus tracking (copy them from Google Maps).", "Times like 07:40."],
    columns: [
      c("route_code", "Route code", ["routecode", "routeno", "route", "busroute"], "R1", true),
      c("route_name", "Route name", ["routename", "name"], "Sector 15 loop"),
      c("annual_fee", "Annual fee", ["annualfee", "fee", "transportfee"], "12000"),
      c("stop_no", "Stop no", ["stopno", "seq", "sequence", "order", "stopnumber"], "1", true),
      c("stop_name", "Stop name", ["stopname", "stop", "pickuppoint", "point"], "Sector 15 market", true),
      c("landmark", "Landmark", ["landmark"], "Near the post office"),
      c("latitude", "Latitude", ["latitude", "lat"], "28.6139", true),
      c("longitude", "Longitude", ["longitude", "lng", "long", "lon"], "77.2090", true),
      c("morning_time", "Morning time", ["morningtime", "pickuptime", "amtime", "am"], "07:40"),
      c("evening_time", "Evening time", ["eveningtime", "droptime", "pmtime", "pm"], "14:50"),
    ] },
  { kind: "riders", title: "Bus riders", maxRows: 2000,
    what: "Which student rides which route this year, and from which stop. Import routes first.",
    notes: ["Stops by name or by stop number. Drop stop defaults to the pickup stop."],
    columns: [
      c("admission_no", "Admission no", ["admissionno", "admno", "admissionnumber"], "KV250201", true),
      c("route_code", "Route code", ["routecode", "routeno", "route"], "R1", true),
      c("pickup_stop", "Pickup stop", ["pickupstop", "pickup", "stop", "boardingpoint"], "Sector 15 market", true),
      c("drop_stop", "Drop stop", ["dropstop", "drop", "droppoint"], ""),
    ] },
];

export type Source = "generic" | "fedena" | "camu" | "entab";
export const SOURCES: { id: Source; label: string; note: string }[] = [
  { id: "generic", label: "Excel or CSV (our template, or any sheet)", note: "Column names are matched by their usual spellings." },
  { id: "fedena", label: "Fedena export", note: "Based on Fedena's public documents; verify with a real export file." },
  { id: "camu", label: "Camu export", note: "Based on Camu's public pages; verify with a real export file." },
  { id: "entab", label: "Entab CampusCare export", note: "Based on CampusCare's public help; verify with a real export file." },
];

// Extra column names per source and kind (squashed: lower case letters and digits only).
const PRESET_ALIASES: Record<Exclude<Source, "generic">, Partial<Record<Kind, Record<string, string[]>>>> = {
  fedena: {
    students: { admissionNo: ["admissionno", "admission_no"], dob: ["dateofbirth"], phone: ["phone1", "fatherphone", "guardianmobile", "mobilephone"],
      parentName: ["guardianfirstname", "fatherfirstname"], email: ["guardianemail"], studentEmail: ["studentemail"], rollNo: ["rollnumber"] },
    staff: { employeeCode: ["employeenumber", "employeeno"], role: ["employeecategory", "employeeposition", "jobtitle"], phone: ["mobilephone"] },
    fee_heads: { name: ["feeparticular", "particularname", "masterfeeparticular"] },
    library: { accessionNo: ["booknumber"], title: ["title"], author: ["author"] },
    marks: { exam: ["examgroup", "examname"], max_marks: ["maximummarks"], marks: ["marks"] },
    routes: { route_code: ["routename"], stop_name: ["stopname", "destination"] },
  },
  camu: {
    students: { admissionNo: ["registerno", "registrationno", "studentid", "enrollno"], fullName: ["studentname"], parentName: ["fathername", "parentname"],
      phone: ["fathermobile", "parentmobile", "parentcontactno"], email: ["fatheremail", "parentemailid"], studentEmail: ["studentemailid", "emailid"], studentPhone: ["studentmobileno"] },
    staff: { employeeCode: ["staffid", "facultyid", "employeeid"], fullName: ["staffname", "facultyname"], role: ["designation"] },
    courses: { code: ["coursecode", "subjectcode"], name: ["coursename", "subjectname"], credits: ["credits"] },
    results: { admission_no: ["registerno", "regno"], course_code: ["subjectcode", "coursecode"], grade: ["grade"], grade_point: ["gradepoint", "gp"] },
    programmes: { code: ["programcode"], name: ["programname"] },
  },
  entab: {
    students: { admissionNo: ["admissionno", "admno", "scholarno"], fullName: ["studentname"], parentName: ["fathersname", "fathername"],
      phone: ["fathermobileno", "fathermobile", "smsmobileno", "mobileno"], email: ["fatheremailid", "fatheremail"], dob: ["dob", "dateofbirth"] },
    staff: { employeeCode: ["empcode", "employeecode"], fullName: ["employeename", "empname"], role: ["designation"] },
    fee_heads: { name: ["feehead", "feeheadname"] },
    opening_balances: { admission_no: ["admissionno", "admno"], amount: ["balance", "dueamount", "previousdues", "arrear", "arrears"] },
    library: { accessionNo: ["accessionno", "accno"], title: ["booktitle", "title"] },
    routes: { route_code: ["routeno", "routecode"], stop_name: ["stoppagename", "stoppage", "busstop"] },
    riders: { route_code: ["routeno"], pickup_stop: ["stoppage", "stoppagename"] },
  },
};

export const squash = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const tidy = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

export type Mapped = {
  rows: (Record<string, string> & { line: number })[];
  matched: { key: string; label: string; header: string | null }[];
  ignored: string[];
  problem: string | null;
};

/** Match the file's headings to the kind's columns (template names, usual spellings, then the chosen source's names). */
export function mapFile(spec: KindSpec, cells: string[][], source: Source): Mapped {
  const nonEmpty = cells.filter((r) => r && r.some((x) => tidy(x) !== ""));
  if (!nonEmpty.length) return { rows: [], matched: [], ignored: [], problem: "The file is empty." };
  const headerRow = cells.findIndex((r) => r && r.some((x) => tidy(x) !== ""));
  const header = cells[headerRow].map((h) => squash(h ?? ""));
  const extra = source === "generic" ? {} : PRESET_ALIASES[source][spec.kind] ?? {};
  const used = new Set<number>();
  const at: Record<string, number> = {};
  // exact label first, then aliases, then preset aliases: a column is used once
  for (const pass of [0, 1, 2] as const) {
    for (const col of spec.columns) {
      if (at[col.key] !== undefined) continue;
      const names = pass === 0 ? [squash(col.label), squash(col.key)] : pass === 1 ? col.aliases : extra[col.key] ?? [];
      const idx = header.findIndex((h, i) => !used.has(i) && h !== "" && names.includes(h));
      if (idx >= 0) { at[col.key] = idx; used.add(idx); }
    }
  }
  // joins: First / Middle / Last name, and Class + Section in two columns (students)
  const find = (names: string[]) => header.findIndex((h, i) => !used.has(i) && names.includes(h));
  let nameParts: number[] = [];
  const nameKey = spec.columns.find((x) => x.key === "fullName")?.key;
  if (nameKey && at[nameKey] === undefined) {
    nameParts = [find(["firstname", "studentfirstname", "fname", "givenname"]), find(["middlename", "mname"]), find(["lastname", "surname", "studentlastname", "lname", "familyname"])].filter((i) => i >= 0);
    if (nameParts.length) nameParts.forEach((i) => used.add(i));
  }
  let classIdx = -1, sectionIdx = -1;
  if (spec.kind === "students" && at.section === undefined) {
    classIdx = find(["class", "standard", "grade", "batch", "course", "classname", "currentclass"]);
    if (classIdx >= 0) used.add(classIdx);
    sectionIdx = find(["section", "division", "div", "sectionname", "batchname"]);
    if (sectionIdx >= 0) used.add(sectionIdx);
  }
  const matched = spec.columns.map((col) => ({
    key: col.key, label: col.label,
    header: at[col.key] !== undefined ? tidy(cells[headerRow][at[col.key]])
      : col.key === nameKey && nameParts.length ? nameParts.map((i) => tidy(cells[headerRow][i])).join(" + ")
      : col.key === "section" && classIdx >= 0 ? [classIdx, sectionIdx].filter((i) => i >= 0).map((i) => tidy(cells[headerRow][i])).join(" + ")
      : null,
  }));
  const missing = matched.filter((m) => !m.header && spec.columns.find((x) => x.key === m.key)?.required);
  const ignored = header.map((h, i) => (!used.has(i) && h ? tidy(cells[headerRow][i]) : "")).filter(Boolean);
  if (missing.length) {
    return { rows: [], matched, ignored, problem: `These columns were not found: ${missing.map((m) => m.label).join(", ")}. Rename the headings in the file, or download the template to see them.` };
  }
  const rows: Mapped["rows"] = [];
  for (let r = headerRow + 1; r < cells.length; r++) {
    const row = cells[r] ?? [];
    if (!row.some((x) => tidy(x) !== "")) continue;
    const out: Record<string, string> & { line: number } = { line: r + 1 } as Record<string, string> & { line: number };
    for (const col of spec.columns) {
      if (at[col.key] !== undefined) out[col.key] = tidy(row[at[col.key]]);
      else if (col.key === nameKey && nameParts.length) out[col.key] = nameParts.map((i) => tidy(row[i])).filter(Boolean).join(" ");
      else if (col.key === "section" && classIdx >= 0) out[col.key] = [tidy(row[classIdx]), sectionIdx >= 0 ? tidy(row[sectionIdx]) : ""].filter(Boolean).join("-");
      else out[col.key] = "";
    }
    rows.push(out);
  }
  if (!rows.length) return { rows: [], matched, ignored, problem: "The file has headings but no rows under them." };
  if (rows.length > spec.maxRows) return { rows: [], matched, ignored, problem: `Please import at most ${spec.maxRows} rows at a time (this file has ${rows.length}). Split it into smaller files.` };
  return { rows, matched, ignored, problem: null };
}

export function templateRows(spec: KindSpec): { headers: string[]; example: string[] } {
  return { headers: spec.columns.map((x) => x.label), example: spec.columns.map((x) => x.example) };
}
