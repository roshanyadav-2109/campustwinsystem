import "server-only";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

// Access log (package A). Every reveal of a phone, email, PAN or address to staff, proof download, receipt print and export goes
// through here so it lands in alum.access_event (Settings, Access log: owner and office admins). The database ignores a caller
// with no office role, and logs a repeated view of the same thing within 10 minutes once.
export type AccessKind = "view" | "download" | "export" | "reveal_contact" | "reveal_pan" | "reveal_address" | "proof_view" | "search" | "print" | "receipt" | "break_glass" | "other";
export const ACCESS_KINDS: [AccessKind, string][] = [
  ["view", "Viewed"], ["download", "Downloaded"], ["export", "Exported"], ["reveal_contact", "Contact details shown"], ["reveal_pan", "PAN shown"],
  ["reveal_address", "Address shown"], ["proof_view", "Proof document viewed"], ["search", "Searched"], ["print", "Printed"], ["receipt", "Receipt issued or printed"],
  ["break_glass", "Emergency access"], ["other", "Other"],
];

/** ref is "entity:id", for example "member:123". */
export async function logAccess(ctx: Pick<Ctx, "db" | "org">, kind: AccessKind, ref: string, label?: string | null, reason?: string | null) {
  await loose(ctx.db).rpc("log_access", { p_org: ctx.org.id, p_kind: kind, p_ref: ref, p_label: label ?? null, p_reason: reason ?? null });
}

// Views and exports that are not about personal data go to the audit trail instead.
export async function logAudit(ctx: Pick<Ctx, "db" | "org">, kind: "view" | "export", action: string, entity: string, entityId?: string | number | null, label?: string | null) {
  await loose(ctx.db).rpc("audit_event", {
    p_org: ctx.org.id, p_kind: kind, p_action: action, p_entity: entity, p_entity_id: entityId == null ? null : String(entityId), p_label: label ?? null,
  });
}
