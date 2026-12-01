// Resume shapes, templates and form parsing (package B). Safe for client and server.
// The database (plc._resume_clean) is the real check; this keeps forms tidy and messages early.

export type Entry = Partial<Record<"title" | "role" | "from" | "to" | "description" | "link" | "organisation" | "name" | "issuer" | "year" | "label" | "url", string>>;
export type ResumeData = {
  summary?: string;
  projects?: Entry[];
  experience?: Entry[];
  skills?: string[];
  certifications?: Entry[];
  achievements?: string[];
  links?: Entry[];
  activities?: string[];
};

export const TEMPLATES: { key: "classic" | "modern" | "compact"; label: string; note: string }[] = [
  { key: "classic", label: "Classic", note: "One column, serif headings; what most recruiters expect." },
  { key: "modern", label: "Modern", note: "Skills and links in a side column." },
  { key: "compact", label: "Compact", note: "Tighter spacing to fit one page." },
];

export const APPROVAL_LABEL: Record<string, string> = {
  draft: "Draft", submitted: "Waiting for the office", approved: "Approved", changes_requested: "Changes asked",
};
export const APPROVAL_TONE: Record<string, "ok" | "warn" | "bad" | "off"> = {
  draft: "off", submitted: "warn", approved: "ok", changes_requested: "bad",
};

export const LIMITS = { projects: 8, experience: 8, certifications: 12, links: 8, skills: 40, achievements: 12, activities: 12 } as const;

const clip = (v: FormDataEntryValue | null, n: number) => String(v ?? "").trim().slice(0, n);
const lines = (v: FormDataEntryValue | null, max: number, n = 300) =>
  String(v ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, max).map((x) => x.slice(0, n));
const httpsOrEmpty = (v: string) => (!v ? "" : /^https:\/\//i.test(v) ? v : `https://${v.replace(/^http:\/\//i, "")}`);

// Repeating groups are posted as <group>.<index>.<field>.
function group(f: FormData, name: string, fields: (keyof Entry)[], max: number): Entry[] {
  const out: Entry[] = [];
  for (let i = 0; i < max; i++) {
    const e: Entry = {};
    for (const k of fields) {
      const v = clip(f.get(`${name}.${i}.${k}`), k === "description" ? 1500 : 200);
      if (v) e[k] = k === "link" || k === "url" ? httpsOrEmpty(v) : v;
    }
    if (Object.keys(e).length) out.push(e);
  }
  return out;
}

export function dataFromForm(f: FormData): ResumeData {
  const d: ResumeData = {};
  const summary = clip(f.get("summary"), 1200);
  if (summary) d.summary = summary;
  const projects = group(f, "projects", ["title", "role", "from", "to", "description", "link"], LIMITS.projects);
  if (projects.length) d.projects = projects;
  const experience = group(f, "experience", ["organisation", "role", "from", "to", "description"], LIMITS.experience);
  if (experience.length) d.experience = experience;
  const certifications = group(f, "certifications", ["name", "issuer", "year", "link"], LIMITS.certifications);
  if (certifications.length) d.certifications = certifications;
  const links = group(f, "links", ["label", "url"], LIMITS.links);
  if (links.length) d.links = links;
  const skills = String(f.get("skills") ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, LIMITS.skills).map((x) => x.slice(0, 60));
  if (skills.length) d.skills = skills;
  const achievements = lines(f.get("achievements"), LIMITS.achievements);
  if (achievements.length) d.achievements = achievements;
  const activities = lines(f.get("activities"), LIMITS.activities);
  if (activities.length) d.activities = activities;
  return d;
}

export type ResumeView = {
  id: number; title: string; template: "classic" | "modern" | "compact"; data: ResumeData; approval: string; review_note: string | null;
  is_default: boolean; updated_at: string; show_photo: boolean;
  student: { id: number; name: string; email: string | null; phone: string | null; programme: string | null; branch: string | null; batch_year: number | null;
             campus: string | null; roll_number: string | null; headline: string | null; linkedin: string | null; github: string | null; portfolio: string | null };
  education: { cgpa: number | null; tenth_pct: number | null; twelfth_pct: number | null; diploma_pct: number | null; ug_pct: number | null;
               active_backlogs: number; verified_via: string | null; terms: { term: number; label: string | null; sgpa: number | null }[] };
};
