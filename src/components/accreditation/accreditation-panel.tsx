import { createClient } from "@/lib/supabase/server";
import { Btn } from "@/ui/parts";
import { Bar } from "@/ui/kit";
import { Figures, num } from "@/components/lead/parts";

// Home panel for the IQAC (0270): how much of outcome-based education is in place.
export async function AccreditationPanel() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("accreditation_summary" as never);
  const s = data as { programmes: number; programmes_with_pos: number; courses: number; courses_with_cos: number; courses_tagged: number; students: number } | null;
  if (!s) return null;
  const share = (title: string, done: number, all: number, tab: string) => ({ title, value: num(done), word: `of ${num(all)}`, href: `/dashboard/accreditation?tab=${tab}`,
    graph: all > 0 && <Bar pct={(100 * done) / all} label={`${done} of ${all}`} /> });
  return (
    <Figures title="Accreditation" right={<Btn size={28} href="/dashboard/accreditation">NAAC, NBA and NIRF reports</Btn>} items={[
      share("Programmes with outcomes (POs)", s.programmes_with_pos, s.programmes, "nba"),
      share("Courses with outcomes (COs)", s.courses_with_cos, s.courses, "outcomes"),
      share("Courses measuring attainment", s.courses_tagged, s.courses, "outcomes"),
      { title: "Students", value: num(s.students), href: "/dashboard/accreditation?tab=naac" },
    ]} />
  );
}
