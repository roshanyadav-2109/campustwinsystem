import "server-only";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

// Access log (package A). Every read of a confidential ticket, attachment download or export goes through here so it
// lands in desk.access_event, visible to the owner and desk admins at Settings, Access log. The database ignores a caller
// with no role in the organisation, and logs a repeated view of the same thing within 10 minutes once.
export type AccessAction = "view" | "download" | "export" | "print" | "search" | "add_case_member" | "break_glass";
export const ACCESS_ACTIONS: [AccessAction, string][] = [
  ["view", "Viewed"], ["download", "Downloaded"], ["export", "Exported"], ["print", "Printed"], ["search", "Searched"],
  ["add_case_member", "Added to a case"], ["break_glass", "Emergency access"],
];

export async function logAccess(ctx: Pick<Ctx, "db" | "org">, action: AccessAction, entity: string, entityId?: string | number | null, label?: string | null, reason?: string | null) {
  await loose(ctx.db).rpc("access_event", {
    p_org: ctx.org.id, p_action: action, p_entity: entity, p_entity_id: entityId == null ? null : String(entityId), p_label: label ?? null, p_reason: reason ?? null,
  });
}

// Views and exports that are not about a confidential case go to the audit trail instead.
export async function logAudit(ctx: Pick<Ctx, "db" | "org">, kind: "view" | "export", action: string, entity: string, entityId?: string | number | null, label?: string | null) {
  await loose(ctx.db).rpc("audit_event", {
    p_org: ctx.org.id, p_kind: kind, p_action: action, p_entity: entity, p_entity_id: entityId == null ? null : String(entityId), p_label: label ?? null,
  });
}
