import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { day } from "@/components/linkd/request-views";
import { PageHead } from "@/ui/parts";
import { None } from "@/components/student/record-list";
import { GrievanceHome } from "@/components/grievances/grievance-home";
import type { AskType } from "@/components/student/ask-form";

type Row = { ref: string; subject: string | null; type: string | null; status: string; label: string; created_at: string; updated_at: string };
type Home = { can: boolean; on?: boolean; reason?: string; kind?: "student" | "parent"; edition?: string; writable?: boolean; reopen_days?: number;
  types?: AskType[]; children?: { id: number; name: string }[] | null; rows?: Row[] };

// Students (every edition) and parents (schools; colleges and universities only when the institution allows) raise grievances
// to the institution. They are handled in Eternity Desk by the cell concerned (0905).
export default async function GrievancesPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const denied = await guardTab("/dashboard/grievances");
  if (denied) return denied;
  const typeId = Number((await searchParams).type) || null;
  const { data } = await (await createClient()).rpc("grievance_home" as never);
  const d = (data ?? { can: false }) as unknown as Home;
  if (!d.can || !d.on) {
    return (
      <div>
        <PageHead title="Grievance" />
        <None art="not-set-up">{!d.can ? "Only students and parents can raise grievances here." : d.reason === "parents" ? "Your institution takes grievances from students only." : "Your institution has not set up grievances yet."}</None>
      </div>
    );
  }
  return (
    <GrievanceHome types={d.types ?? []} first={typeId} closed={d.writable === false} kids={d.kind === "parent" ? d.children ?? [] : null}
      rows={(d.rows ?? []).map((r) => ({ ref: r.ref, name: r.subject ?? r.type ?? "Grievance", type: r.type ?? "", label: r.label, sent: day(r.created_at), changed: day(r.updated_at) }))} />
  );
}
