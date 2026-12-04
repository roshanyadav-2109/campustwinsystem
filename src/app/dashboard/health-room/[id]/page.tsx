import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getMedicalRecord } from "@/lib/data/medical";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { MedicalRecordView } from "@/components/medical/record-view";

// One student's full medical record, for the school nurse (the read is logged in the database).
export default async function StudentHealthPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab("/dashboard/health-room");
  if (denied) return denied;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return <EmptyState art="no-results" title="No such student" />;
  const r = await getMedicalRecord(id);
  if (!r.ok) return <EmptyState art="no-access" title="This record can't be opened" hint={r.error} />;
  return (
    <div>
      <div className="mb-2 text-[13px]"><Link href="/dashboard/health-room" className="text-[#2a5ee0] hover:underline">← Health room</Link></div>
      <PageHeader title={r.record.student.name} description={`Medical record${r.record.student.class ? ` · ${r.record.student.class}` : ""}`} />
      <MedicalRecordView record={r.record} canEdit canUpload />
    </div>
  );
}
