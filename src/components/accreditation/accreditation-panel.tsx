import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatCard } from "@/components/dashboards/parts";

// Home panel for the IQAC (0270): how much of outcome-based education is in place.
export async function AccreditationPanel() {
  const { createClient } = await import("@/lib/supabase/server");
  const supabase = await createClient();
  const { data } = await supabase.rpc("accreditation_summary" as never);
  const s = data as { programmes: number; programmes_with_pos: number; courses: number; courses_with_cos: number; courses_tagged: number; students: number } | null;
  if (!s) return null;
  return (
    <Card className="mb-5">
      <CardHeader eyebrow="Accreditation" title="Outcome-based education" action={<Link href="/dashboard/accreditation" className="text-[13px] text-[#2a5ee0] hover:underline">NAAC, NBA and NIRF reports</Link>} />
      <CardBody>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Programmes with POs" value={`${s.programmes_with_pos} / ${s.programmes}`} tone={s.programmes_with_pos < s.programmes ? "watch" : "up"} href="/dashboard/accreditation?tab=nba" />
          <StatCard label="Courses with COs" value={`${s.courses_with_cos} / ${s.courses}`} tone={s.courses_with_cos < s.courses ? "watch" : "up"} href="/dashboard/accreditation?tab=outcomes" />
          <StatCard label="Courses measuring attainment" value={`${s.courses_tagged} / ${s.courses}`} tone={s.courses_tagged < s.courses ? "watch" : "up"} href="/dashboard/accreditation?tab=outcomes" />
          <StatCard label="Students" value={s.students} href="/dashboard/accreditation?tab=naac" />
        </div>
      </CardBody>
    </Card>
  );
}
