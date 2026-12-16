import "server-only";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

// Access log (package A): every reveal of an applicant's contact details, every download and every export lands in adm.access_event
// (Settings, Access log: heads). A repeated view of the same thing within 10 minutes is logged once.
export type AccessKind = "view" | "download" | "export" | "reveal_contact" | "reveal_id" | "search" | "print" | "other";
export const ACCESS_KINDS: [AccessKind, string][] = [
  ["view", "Viewed"], ["download", "Downloaded"], ["export", "Exported"], ["reveal_contact", "Contact details shown"],
  ["reveal_id", "ID details shown"], ["search", "Searched"], ["print", "Printed"], ["other", "Other"],
];
export const ACTOR_KIND: Record<string, string> = { staff: "", applicant: " (applicant)", platform: " (Eternity staff)", system: "" };

/** ref is "entity:id", for example "lead:123". */
export async function logAccess(ctx: Pick<Ctx, "db" | "org">, kind: AccessKind, ref: string, label?: string | null) {
  await loose(ctx.db).rpc("log_access", { p_org: ctx.org.id, p_kind: kind, p_ref: ref, p_label: label ?? null });
}

// Views and exports that are not about personal data go to the audit trail instead (office people only).
export async function logAudit(ctx: Pick<Ctx, "db" | "org">, kind: "view" | "export", action: string, entity: string, entityId?: string | number | null, label?: string | null) {
  await loose(ctx.db).rpc("audit_event", {
    p_org: ctx.org.id, p_kind: kind, p_action: action, p_entity: entity, p_entity_id: entityId == null ? null : String(entityId), p_label: label ?? null,
  });
}
