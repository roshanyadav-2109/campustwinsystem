import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { isExamsDept } from "@/lib/roles";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { ExamAreas } from "@/components/settings/exam-areas";

// Settings → Exam areas: where online tests may be taken (each campus marks its own).
export default async function ExamAreasPage() {
  const denied = await guardTab("/dashboard/settings/exam-areas");
  if (denied) return denied;
  const session = await getSession();
  const supabase = await createClient();
  const { data } = await supabase.rpc("list_geo_zones" as never);
  return (
    <div className="space-y-4">
      <PageHeader title="Exam areas" description="The places where an online test can require students to be: a centre and a radius. Each campus marks its own areas; a test then chooses which of them count." />
      <ExamAreas zones={(data ?? []) as unknown as { id: number; name: string; lat: number; lng: number; radius_m: number }[]} canEdit={isExamsDept(session)} />
    </div>
  );
}
