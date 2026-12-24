import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { isExamsDept } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { ExamAreas } from "@/components/settings/exam-areas";

// Settings → Exam areas: where online tests may be taken (each campus marks its own).
export default async function ExamAreasPage() {
  const denied = await guardTab("/dashboard/settings/exam-areas");
  if (denied) return denied;
  const session = await getSession();
  const supabase = await createClient();
  const { data } = await supabase.rpc("list_geo_zones" as never);
  return <ExamAreas zones={(data ?? []) as unknown as { id: number; name: string; lat: number; lng: number; radius_m: number }[]} canEdit={isExamsDept(session)} />;
}
