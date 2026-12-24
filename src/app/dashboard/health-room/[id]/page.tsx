import { guardTab } from "@/lib/access";
import { getMedicalRecord } from "@/lib/data/medical";
import { MedicalDesk } from "@/components/medical/record-desk";
import { None } from "@/components/student/record-list";
import { PageHead } from "@/ui/parts";

const BACK = { href: "/dashboard/health-room", label: "Health room" };

// One student's full medical record, for the school nurse (the read is logged in the database).
export default async function StudentHealthPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab("/dashboard/health-room");
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return <><PageHead title="Medical record" back={BACK} /><None>No such student.</None></>;
  const r = await getMedicalRecord(id);
  if (!r.ok) return <><PageHead title="Medical record" back={BACK} /><None>{r.error}</None></>;
  return <MedicalDesk record={r.record} />;
}
