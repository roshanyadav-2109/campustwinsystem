// Labels and lists for the employee master. Values are what the database stores.

export const STAFF_CATEGORIES = [
  ["teaching", "Teaching"],
  ["non_teaching", "Non-teaching"],
  ["admin", "Administration"],
  ["support", "Support"],
] as const;

export const POST_TYPES = [
  ["aided", "Aided"],
  ["self_financing", "Self-financing"],
  ["contract", "Contract"],
  ["guest", "Guest"],
  ["management", "Management"],
] as const;

export const MARITAL = [
  ["single", "Single"], ["married", "Married"], ["widowed", "Widowed"], ["divorced", "Divorced"], ["separated", "Separated"],
] as const;

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

export const RELATIONS = [
  ["spouse", "Spouse"], ["child", "Child"], ["father", "Father"], ["mother", "Mother"], ["sibling", "Sibling"], ["other", "Other"],
] as const;

export const NOMINEE_FOR = [["all", "All"], ["pf", "Provident fund"], ["gratuity", "Gratuity"], ["insurance", "Insurance"]] as const;

export const QUAL_LEVELS = [
  ["secondary", "Secondary (10th)"], ["senior_secondary", "Senior secondary (12th)"], ["diploma", "Diploma"],
  ["graduate", "Graduate"], ["postgraduate", "Postgraduate"], ["mphil", "M.Phil"], ["phd", "Ph.D"],
  ["net", "NET"], ["set", "SET"], ["slet", "SLET"], ["bed", "B.Ed"], ["other", "Other"],
] as const;

export const SERVICE_KINDS = [
  ["probation_extended", "Probation extended"],
  ["confirmed", "Confirmed"],
  ["transferred", "Transferred"],
  ["promoted", "Promoted"],
  ["increment", "Increment"],
  ["pay_revised", "Pay revised"],
  ["leave_without_pay", "Leave without pay"],
  ["suspended", "Suspended"],
  ["reinstated", "Reinstated"],
  ["warning", "Warning"],
  ["punishment", "Punishment"],
  ["award", "Award or recognition"],
  ["note", "Note"],
] as const;
// "left" is no longer added by hand (0662: leaving goes through Separations) but old entries keep their label
export const SERVICE_LABEL: Record<string, string> = { joined: "Joined", left: "Left the organisation", ...Object.fromEntries(SERVICE_KINDS) };

export const DOC_KINDS = [
  ["resume", "Resume"], ["offer_letter", "Offer letter"], ["appointment_letter", "Appointment letter"],
  ["id_proof", "ID proof"], ["address_proof", "Address proof"], ["education", "Education certificate"],
  ["experience", "Experience certificate"], ["pan_card", "PAN card"], ["bank_proof", "Bank proof"],
  ["medical", "Medical"], ["photo", "Photo"], ["other", "Other"],
] as const;

export const LETTER_KINDS: Record<string, string> = {
  appointment: "Appointment", confirmation: "Confirmation", experience: "Experience", relieving: "Relieving",
  salary_certificate: "Salary certificate", other: "Other",
};

// Merge fields filled from the employee record. Any other {{field}} in a
// template is asked for when the letter is issued.
export const STANDARD_FIELDS = [
  "letter_no", "issue_date", "organisation", "employee_name", "employee_code", "designation", "department",
  "location", "employment_type", "date_of_joining", "date_of_leaving", "confirmation_date", "probation_end", "address",
] as const;

export function extraFields(body: string, subject: string | null): string[] {
  const found = new Set<string>();
  for (const m of `${subject ?? ""}\n${body}`.matchAll(/\{\{([a-z_]{1,40})\}\}/g)) {
    if (!(STANDARD_FIELDS as readonly string[]).includes(m[1])) found.add(m[1]);
  }
  return [...found];
}

export const label = (list: readonly (readonly [string, string])[], v: string | null | undefined) =>
  list.find(([k]) => k === v)?.[1] ?? (v ?? "");

export const humanField = (k: string) => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

// Files: only these types, up to 10 MB.
export const DOC_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
export const DOC_MAX_BYTES = 10 * 1024 * 1024;

// Columns of the import sheet: key, heading in the template, a sample value, other headings accepted.
export const IMPORT_COLUMNS: { key: string; head: string; sample: string; alias?: string[] }[] = [
  { key: "code", head: "Employee number", sample: "E-001", alias: ["employee code", "emp code", "code", "emp no", "employee id"] },
  { key: "full_name", head: "Full name", sample: "Asha Rao", alias: ["name", "employee name"] },
  { key: "email", head: "Work email", sample: "asha@school.example", alias: ["email", "email id", "official email"] },
  { key: "phone", head: "Phone", sample: "9876543210", alias: ["mobile", "mobile no", "phone number"] },
  { key: "gender", head: "Gender", sample: "female" },
  { key: "date_of_birth", head: "Date of birth", sample: "15/08/1985", alias: ["dob", "birth date"] },
  { key: "date_of_joining", head: "Date of joining", sample: "01/06/2015", alias: ["joining date", "doj"] },
  { key: "department", head: "Department", sample: "Science" },
  { key: "designation", head: "Designation", sample: "Lecturer" },
  { key: "location", head: "Location", sample: "Main campus", alias: ["campus", "branch", "work location"] },
  { key: "staff_category", head: "Staff category", sample: "teaching", alias: ["category", "teaching or non teaching"] },
  { key: "post_type", head: "Post type", sample: "aided", alias: ["post"] },
  { key: "employment_type", head: "Employment type", sample: "permanent", alias: ["type"] },
  { key: "manager_code", head: "Reports to (employee number)", sample: "E-000", alias: ["reporting manager", "manager code", "reports to", "manager"] },
  { key: "probation_end", head: "Probation end", sample: "", alias: ["probation end date"] },
  { key: "confirmation_date", head: "Confirmation date", sample: "" },
  { key: "personal_email", head: "Personal email", sample: "" },
  { key: "blood_group", head: "Blood group", sample: "O+" },
  { key: "marital_status", head: "Marital status", sample: "married" },
  { key: "uan", head: "UAN", sample: "" },
  { key: "esi_ip", head: "ESI number", sample: "", alias: ["esi ip", "esi no", "esic number"] },
  { key: "aadhaar_last4", head: "Aadhaar last 4 digits", sample: "", alias: ["aadhaar", "aadhaar last 4"] },
  { key: "pan", head: "PAN", sample: "" },
  { key: "bank_account", head: "Bank account number", sample: "", alias: ["account number", "bank account", "account no"] },
  { key: "ifsc", head: "IFSC", sample: "", alias: ["ifsc code"] },
  { key: "bank_name", head: "Bank name", sample: "", alias: ["bank"] },
];
