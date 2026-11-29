"use client";
import { createClient } from "@/lib/supabase/client";

// The access log from the browser (migration 0250): downloads made in the page
// and views of sensitive records. Fire and forget; never blocks the person.
export function logDownload(entity: string, label: string, detail?: Record<string, unknown>): void {
  try {
    void createClient().rpc("log_access" as never, { p_kind: "export", p_entity: entity, p_entity_id: null, p_label: label.slice(0, 200), p_detail: detail ?? null } as never)
      .then(() => undefined, () => undefined);
  } catch { /* the log never stops a download */ }
}

export function logView(entity: string, entityId: string | number | null, label?: string | null): void {
  try {
    void createClient().rpc("log_access" as never, { p_kind: "view", p_entity: entity, p_entity_id: entityId == null ? null : String(entityId), p_label: label ?? null, p_detail: null } as never)
      .then(() => undefined, () => undefined);
  } catch { /* ignore */ }
}
