// Attendance machines (0910): the campus's biometric / RFID / face machines. One register shared with Eternity HR
// (hr.punch_device): HR adds staff machines and may tick "students too"; the campus office adds student-only machines here.
// The machines push to the HR address (the same endpoints, queue and secret for every machine). Pure helpers.

export const PUNCH_HOST = process.env.NEXT_PUBLIC_PUNCH_HOST || "hrms.campustwin.org";

export type Machine = {
  id: number; name: string; vendor: string; serial: string | null; model: string | null; tz: string; token_hint: string;
  place_kind: string; unit_id: number | null; unit: string | null; unit_kind: string | null; for_staff: boolean; for_students: boolean;
  direction_mode: string; active: boolean; retired_at: string | null; last_seen_at: string | null; last_push_at: string | null; online: boolean;
  students_today: number; staff_today: number; unmatched: number;
};

export const MAKES: [string, string][] = [
  ["zkteco", "eSSL / ZKTeco / Identix (ADMS push)"], ["hikvision", "Hikvision face or card"], ["cosec", "Matrix COSEC"],
  ["biostar", "Suprema BioStar"], ["realtime", "Realtime"], ["mantra", "Mantra"], ["other", "Other (sends JSON)"],
];
export const PLACES: [string, string][] = [
  ["entry", "Entry gate"], ["hostel", "Hostel"], ["library", "Library"], ["classroom", "Classroom block"], ["other", "Other"],
];
export const WAYS: [string, string][] = [
  ["auto", "Turn each punch round (in, out, in...)"], ["machine", "Use the machine's in / out key"], ["in", "In only"], ["out", "Out only"],
];
// which kind of Operations unit fits each place
export const UNIT_KINDS: Record<string, string[]> = { entry: ["gate"], hostel: ["hostel", "block"], library: ["library"], classroom: [], other: [] };

export const placeLabel = (k: string) => PLACES.find((p) => p[0] === k)?.[1] ?? k;
export const makeLabel = (k: string) => MAKES.find((p) => p[0] === k)?.[1].split(" (")[0] ?? k;
export const useLabel = (m: Pick<Machine, "for_staff" | "for_students">) =>
  m.for_staff && m.for_students ? "Staff and students" : m.for_students ? "Students" : "Staff only";

export const MACHINE_TABS = [
  { href: "/machines", label: "Machines" }, { href: "/machines/punches", label: "Punches" },
  { href: "/machines/unmatched", label: "Unmatched" }, { href: "/machines/settings", label: "Settings" },
];

// Online = heard from in the last 15 minutes (worked out in the database: polls are answered without it, "seen" is written every 5).
export function machineState(m: Pick<Machine, "active" | "retired_at" | "last_seen_at" | "online">): { tone: "ok" | "warn" | "off"; text: string } {
  if (m.retired_at) return { tone: "off", text: "Retired" };
  if (!m.active) return { tone: "off", text: "Switched off" };
  if (!m.last_seen_at) return { tone: "off", text: "Never heard from" };
  return m.online ? { tone: "ok", text: "Online" } : { tone: "warn", text: "Silent" };
}
