import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// How long homework files are kept (0236), the files waiting to be deleted, and the daily deletion itself.

export type RetentionMode = "forever" | "days" | "semester_end" | "session_end" | "student_left";
export type Retention = { teacher_mode: RetentionMode; teacher_days: number; student_mode: RetentionMode; student_days: number; higher_ed: boolean };
export type Hold = { id: number; homework_id: number | null; student_id: number | null; label: string; reason: string; created_at: string };
export type DueFile = { id: number; delete_after: string; name: string; size: number | null; homework_id: number; homework: string; class_section: string | null; student_id: number | null; student: string | null };
export type DriveInvite = { id: number; email: string; created_at: string; expires_at: string; state: "waiting" | "used" | "cancelled" | "expired"; emailed: boolean; by_name: string | null; provider?: "google" | "microsoft" };

export async function getRetentionPage(): Promise<{ retention: Retention | null; holds: Hold[]; due: DueFile[]; invites: DriveInvite[] }> {
  const supabase = await createClient();
  const [r, h, d, i] = await Promise.all([
    supabase.rpc("file_retention_get" as never),
    supabase.rpc("file_holds" as never),
    supabase.rpc("files_to_be_deleted" as never, { p_limit: 200 } as never),
    supabase.rpc("drive_invites" as never),
  ]);
  return {
    retention: (r.data as Retention | null) ?? null,
    holds: ((h.data ?? []) as Hold[]),
    due: ((d.data ?? []) as DueFile[]),
    invites: ((i.data ?? []) as DriveInvite[]),
  };
}

type DueRow = { id: number; school_id: number; reason: "retention" | "unfinished"; f: Record<string, unknown> & { provider: string; ref: string | null; school_id: number } };

// Remove one stored object. Uses the homework files module's own delete when it has one (it knows every provider,
// including students' own Drives); otherwise our storage and the institution's Drive are handled here.
async function deleteObject(row: DueRow["f"]): Promise<boolean> {
  const mod = (await import("@/lib/files/homework-files")) as Record<string, unknown>;
  const own = mod.deleteHomeworkFileObject as ((r: DueRow["f"]) => Promise<unknown>) | undefined;
  if (typeof own === "function") { await own(row); return true; }
  if (!row.ref) return true;
  if (row.provider === "r2") { const { deletePrivate } = await import("@/lib/r2"); await deletePrivate(row.ref); return true; }
  if (row.provider === "gdrive") { const { driveDelete } = await import("@/lib/gdrive"); await driveDelete(Number(row.school_id), row.ref); return true; }
  return false;   // a kind this fallback does not know: left for the module that does
}

/** One run of the daily deletion: batches of up to 200, a few at a time, for at most ~20 seconds. */
export async function purgeDueFiles(): Promise<{ deleted: number; failed: number }> {
  const admin = createAdminClient();
  const started = Date.now();
  let deleted = 0, failed = 0;
  for (let round = 0; round < 10 && Date.now() - started < 20000; round++) {
    const { data, error } = await admin.rpc("files_due_for_deletion" as never, { p_limit: 200 } as never);
    if (error) throw new Error("could not read the files due");
    const rows = (data ?? []) as DueRow[];
    if (!rows.length) break;
    const done: number[] = [];
    for (let i = 0; i < rows.length && Date.now() - started < 20000; i += 10) {
      const part = rows.slice(i, i + 10);
      const res = await Promise.all(part.map(async (r) => { try { return (await deleteObject(r.f)) ? r.id : null; } catch { return null; } }));
      for (const id of res) if (id != null) done.push(id); else failed++;
    }
    if (!done.length) break;
    const { data: n } = await admin.rpc("files_mark_deleted" as never, { p_ids: done } as never);
    deleted += Number(n ?? 0);
    if (rows.length < 200 || failed > 50) break;
  }
  return { deleted, failed };
}
