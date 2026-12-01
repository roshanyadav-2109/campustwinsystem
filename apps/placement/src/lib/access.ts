import "server-only";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

// Access log (package A). Every reveal of a student's contact details, marks or ID, every resume/document download and every
// export goes through here so it lands in plc.access_event (Settings, Access log: TPO heads). Works for office people, students
// and recruiters of the organisation (the database records which); anyone else is ignored. A repeated view of the same thing
// within 10 minutes is logged once.
export type AccessKind = "view" | "download" | "export" | "reveal_contact" | "reveal_marks" | "reveal_id" | "proof_view" | "search" | "print" | "break_glass" | "other";
export const ACCESS_KINDS: [AccessKind, string][] = [
  ["view", "Viewed"], ["download", "Downloaded"], ["export", "Exported"], ["reveal_contact", "Contact details shown"], ["reveal_marks", "Marks shown"],
  ["reveal_id", "ID details shown"], ["proof_view", "Proof document viewed"], ["search", "Searched"], ["print", "Printed"],
  ["break_glass", "Emergency access"], ["other", "Other"],
];
export const ACTOR_KIND: Record<string, string> = { staff: "", student: " (student)", recruiter: " (recruiter)", platform: " (Eternity staff)", system: "" };

/** ref is "entity:id", for example "student:123" or "resume_file:9". */
// The app writes through plc.log_access_app (review L2): office people view / download / export / print; a recruiter only the export of
// a drive it can see; everything else is logged by the database functions themselves. `reason` is kept for callers and not sent.
export async function logAccess(ctx: Pick<Ctx, "db" | "org">, kind: AccessKind, ref: string, label?: string | null, _reason?: string | null) {
  void _reason;
  await loose(ctx.db).rpc("log_access_app", { p_org: ctx.org.id, p_kind: kind, p_ref: ref, p_label: label ?? null });
}

// Views and exports that are not about personal data go to the audit trail instead (office people only).
export async function logAudit(ctx: Pick<Ctx, "db" | "org">, kind: "view" | "export", action: string, entity: string, entityId?: string | number | null, label?: string | null) {
  await loose(ctx.db).rpc("audit_event", {
    p_org: ctx.org.id, p_kind: kind, p_action: action, p_entity: entity, p_entity_id: entityId == null ? null : String(entityId), p_label: label ?? null,
  });
}
