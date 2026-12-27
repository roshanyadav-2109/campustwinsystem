// A row of someone's Activity (public.activity_of, 1063) in plain words, and its date and time in India time to the second.
// Pure functions: the page and the "Show more" list both use them, so both write the same.

/** rows loaded at a time ("Show more" loads the next lot) */
export const ACTIVITY_PAGE = 100;

export type ActivityRow = {
  id: number; at: string; kind: string; action: string | null; entity: string | null; label: string | null; fields: string[];
  detail: { rows?: number; reason?: string } | null; ok: boolean;
  /** sign-in rows only (the database leaves them empty on every other row) */
  ip: string | null; ua: string | null; country: string | null; device: string | null;
  /** the homework a submission belongs to */
  about: string | null;
};

const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
/** "25 Dec 2026" */
export const dayOf = (at: string) => DAY.format(new Date(at));
/** "14:07:33" */
export const timeOf = (at: string) => TIME.format(new Date(at));

// table names some older triggers still log under ("library_copy"), and the words a person would use
const NOUN: Record<string, string> = {
  Login: "account details", "Student leave": "leave application", test_attempt: "online test", "Homework file": "homework file",
  "Fee invoice": "fee invoice", "Student profile": "student profile", "Student identity": "student identity details",
};
const noun = (e: string | null) => (e ? NOUN[e] ?? e.replace(/_/g, " ").replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()) : "a record");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const VERB: Record<string, string> = { added: "Added", changed: "Changed", removed: "Removed" };
const HIDE = /(^id$|_id$|_by$|^updated_at$|^created_at$)/;
export const fieldWords = (f: string[], most = 3) => f.filter((x) => !HIDE.test(x)).slice(0, most).map((x) => x.replace(/_/g, " ")).join(", ");

const REASON: Record<string, string> = {
  google_not_registered: "this Google account is not registered here", microsoft_not_registered: "this Microsoft account is not registered here",
  pin_wrong: "wrong PIN", pin_locked: "too many wrong PINs, locked for a while", pin_no_account: "no PIN set for this account",
  pin_new_device: "a new device, waiting for confirmation", password_wrong: "wrong password", throttled: "too many tries, wait a little",
};

// pages whose name is not simply their address
const PAGE: Record<string, string> = { it: "IT", talk: "TALK", hr: "HR", obe: "OBE", nirf: "NIRF" };

/** "Submitted homework: Weekend practice sheet", "Changed marks: Unit Test 1 (30 rows)", "Exported Student list.xlsx" */
export function whatHappened(r: ActivityRow): string {
  const label = r.label?.trim() || null;
  switch (r.kind) {
    case "sign_in": return label?.startsWith("Signed in") ? label : "Signed in";
    case "sign_out": {
      const other = r.detail?.reason?.match(/^device_signed_out:(.+)$/)?.[1];
      return other ? `Signed out a device: ${other}` : "Signed out";
    }
    case "sign_in_failed": {
      const why = r.detail?.reason ?? label?.replace(/^Sign-in refused:\s*/, "") ?? "";
      return why ? `Sign-in failed: ${REASON[why] ?? why.replace(/_/g, " ")}` : "Sign-in failed";
    }
    case "export": return `Exported ${label ?? noun(r.entity)}`;
    case "download": return r.entity === "Homework file" ? "Downloaded a homework file" : `Downloaded ${label ?? noun(r.entity)}`;
    case "refused": {
      const page = r.entity === "Page" && label ? label.replace(/^\/dashboard\/?/, "").split("/")[0].replace(/-/g, " ") : label;
      return page ? `Tried to open ${PAGE[page.toLowerCase()] ?? cap(page)}, no access` : "Tried to open a page, no access";
    }
    case "reveal": return `Looked at a hidden value: ${noun(r.entity)}`;
  }
  // changes
  const a = r.action ?? "changed";
  if (r.entity === "Homework submission") {
    const hw = r.about ? `: ${r.about}` : "";
    if (a === "added") return `Submitted homework${hw}`;
    if (a === "removed") return `Withdrew a homework submission${hw}`;
    return r.fields.some((f) => f === "checked_at" || f === "marks" || f === "remark") ? `Checked homework${hw}` : `Changed a homework submission${hw}`;
  }
  if (r.entity === "Marks") return `${a === "added" ? "Entered" : VERB[a] ?? "Changed"} marks${label ? `: ${label}` : ""}`;
  if (r.entity === "Course results") return `${VERB[a] ?? "Changed"} course results${r.detail?.rows ? ` (${r.detail.rows} ${r.detail.rows === 1 ? "row" : "rows"})` : ""}`;
  if (r.entity === "Homework") return `${a === "added" ? "Set" : VERB[a] ?? "Changed"} homework${label ? `: ${label}` : ""}`;
  if (r.entity === "Student leave" && a === "added") return "Applied for leave";
  const more = label ?? (a === "changed" ? fieldWords(r.fields) : "");
  return `${VERB[a] ?? "Changed"} ${noun(r.entity)}${more ? `: ${more}` : ""}`;
}

const DONE: Record<string, string> = { added: "created", changed: "updated", removed: "deleted" };
/** The event's own name, as a log writes it: "auth.sign_in", "test_paper.updated", "page.refused" */
export function eventName(r: ActivityRow): string {
  if (r.kind.startsWith("sign_")) return `auth.${r.kind}`;
  const thing = (r.entity ?? "record").toLowerCase().replace(/[^a-z0-9]+/g, "_");
  if (r.kind === "export" || r.kind === "download") return `${thing}.${r.kind}ed`;
  if (r.kind === "refused") return `${thing}.refused`;
  if (r.kind === "reveal") return `${thing}.viewed`;
  return `${thing}.${DONE[r.action ?? "changed"] ?? "updated"}`;
}

/** sign-in rows: the browser and device, and the country when known */
export function deviceOf(r: ActivityRow): string {
  if (r.kind !== "sign_in" && r.kind !== "sign_in_failed") return "";
  const where = r.country ? (r.country === "IN" ? "India" : r.country) : "";
  return [r.device || r.ua, where].filter(Boolean).join(", ");
}
