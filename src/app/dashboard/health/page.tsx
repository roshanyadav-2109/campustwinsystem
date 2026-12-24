import { guardTab } from "@/lib/access";
import { getMyChildren } from "@/lib/data/analytics";
import { getMedicalRecord } from "@/lib/data/medical";
import { numParam } from "@/lib/utils";
import { MedicalDesk } from "@/components/medical/record-desk";
import { None } from "@/components/student/record-list";
import { Choice, PageHead } from "@/ui/parts";

// A parent's view of their child's medical record (schools): read it, and add documents such as a doctor's certificate.
export default async function ChildHealthPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const denied = await guardTab("/dashboard/health");
  if (denied) return denied;
  const kids = await getMyChildren();
  if (!kids.length) return <div><PageHead title="Health record" /><None>No child is linked to your account.</None></div>;
  const wanted = numParam((await searchParams).child);
  const child = kids.find((k) => k.id === wanted) ?? kids[0];
  const r = await getMedicalRecord(child.id);
  const switcher = kids.length > 1 && <Choice label="Child" items={kids.map((k) => ({ href: `/dashboard/health?child=${k.id}`, label: k.full_name, active: k.id === child.id }))} />;
  return r.ok ? <MedicalDesk key={child.id} record={r.record} family={{ kids: switcher }} /> : <div><PageHead title="Health record" />{switcher}<None>{r.error}</None></div>;
}
