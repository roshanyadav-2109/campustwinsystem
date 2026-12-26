import { termName } from "@/lib/terms";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { None } from "@/components/student/record-list";
import { PageHead } from "@/ui/parts";
import { createClient } from "@/lib/supabase/server";
import { WorkloadTable, type WorkloadRow } from "@/components/courses/workload-limits";

// Faculty workload this semester (colleges and universities): weekly hours from the courses each
// teacher is allotted (lecture + tutorial + practical), timetabled periods and clashes.
export default async function WorkloadPage() {
  const denied = await guardTab("/dashboard/workload");
  if (denied) return denied;
  const session = await getSession();
  const supabase = await createClient();
  const { data: sem } = await supabase.from("semester" as never).select("id, kind, starts_on").eq("is_current", true).maybeSingle();
  const s = sem as unknown as { id: number; kind: string; starts_on: string } | null;
  if (!session || !s) return <><PageHead title="Workload" /><None>No semester is running now.</None></>;
  const [{ data }, { data: lim }] = await Promise.all([
    supabase.rpc("faculty_workload" as never, { p_semester: s.id } as never),
    supabase.from("school").select("workload_max_hours, workload_min_hours" as "id").eq("id", session.schoolId).maybeSingle(),
  ]);
  const rows = (data ?? []) as unknown as WorkloadRow[];
  const l = lim as unknown as { workload_max_hours: number; workload_min_hours: number } | null;
  const min = l?.workload_min_hours ?? 8, max = l?.workload_max_hours ?? 18;
  return (
    <WorkloadTable rows={rows} min={min} max={max} semester={`${termName(s.kind === "summer" ? "even" : s.kind)} ${s.starts_on.slice(0, 4)}`} file={`Workload ${s.kind} ${s.starts_on.slice(0, 4)}.csv`}
      canSet={session.staffRole === "office" || session.staffRole === "principal"} />
  );
}
