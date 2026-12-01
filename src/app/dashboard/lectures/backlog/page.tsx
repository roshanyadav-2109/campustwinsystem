import Link from "@/components/ui/hover-link";
import { exam } from "@/lib/exam-db";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { BacklogDesk } from "@/components/courses/backlog-classes";
import type { Batch, Waiting, ModeRow } from "@/app/dashboard/courses/backlog-actions";

// Backlog classes (colleges): students taking a failed course again in a class of its own, at any day and time.
export default async function BacklogClassesPage() {
  const denied = await guardTab("/dashboard/lectures");
  if (denied) return denied;
  const session = await getSession();
  if (!session || session.role !== "staff") return <EmptyState art="no-results" title="For staff" />;
  const supabase = await createClient();
  const { data: semData } = await supabase.from("semester" as never).select("id").eq("is_current", true).maybeSingle();
  const sem = semData as unknown as { id: number } | null;
  if (!sem) return <EmptyState art="nothing-yet" title="No current semester" />;
  const [{ data: b }, { data: w }, { data: st }, { data: modes }, { data: types }, { data: iss }] = await Promise.all([
    supabase.rpc("backlog_batches" as never, { p_semester: sem.id } as never),
    supabase.rpc("backlog_waiting" as never, { p_semester: sem.id } as never),
    supabase.from("staff").select("id, full_name").order("full_name").limit(2000),
    supabase.rpc("course_backlog_modes" as never),
    exam(supabase).from("assessment_type").select("id, name, is_numeric").order("name"),
    supabase.rpc("repeat_issues" as never, { p_semester: sem.id } as never),
  ]);
  const courses = ((modes ?? []) as unknown as ModeRow[]).filter((m) => m.backlog_mode === "separate" && m.can_change).map((m) => ({ id: m.course_id, code: m.code, name: m.name }));
  return (
    <div className="space-y-4">
      <PageHeader title="Backlog classes" description="Students taking a failed course again in a class of its own: its own teachers, lectures on any day and at any time, and its own marks. Set which courses have backlog classes in Settings, Programmes." />
      <Link href="/dashboard/lectures" className="text-[13px] text-[#0F6CBD] underline">Back to lectures</Link>
      <BacklogDesk semesterId={sem.id} batches={(b ?? []) as unknown as Batch[]} waiting={(w ?? []) as unknown as Waiting[]}
        staff={((st ?? []) as unknown as { id: number; full_name: string }[]).map((s) => ({ id: s.id, name: s.full_name }))}
        courses={courses} types={((types ?? []) as unknown as { id: number; name: string; is_numeric: boolean }[]).filter((t) => t.is_numeric).map((t) => ({ id: t.id, name: t.name }))}
        issues={(iss ?? []) as unknown as { student_id: number; student_name: string; course_code: string; issue: string }[]} />
    </div>
  );
}
