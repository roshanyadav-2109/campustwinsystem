import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getMyChildren } from "@/lib/data/analytics";
import { getMedicalRecord } from "@/lib/data/medical";
import { numParam } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { MedicalRecordView } from "@/components/medical/record-view";

// A parent's view of their child's medical record (schools): read it, and add documents such as a doctor's certificate.
export default async function ChildHealthPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const denied = await guardTab("/dashboard/health");
  if (denied) return denied;
  const kids = await getMyChildren();
  if (!kids.length) return <div><PageHeader title="Health record" /><EmptyState title="No child is linked to your account" /></div>;
  const wanted = numParam((await searchParams).child);
  const child = kids.find((k) => k.id === wanted) ?? kids[0];
  const r = await getMedicalRecord(child.id);
  return (
    <div>
      <PageHeader title="Health record" description="What the school nurse has recorded. You can add documents, such as a doctor's certificate." />
      {kids.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-1.5">{kids.map((k) => (
          <Link key={k.id} href={`/dashboard/health?child=${k.id}`} className={`rounded-sm border px-3 py-1.5 text-[13px] ${k.id === child.id ? "border-[#0F6CBD] bg-[#EBF3FC] font-semibold text-[#0F6CBD]" : "border-hair bg-surface text-ink-700"}`}>{k.full_name}</Link>
        ))}</div>
      )}
      {r.ok ? <MedicalRecordView record={r.record} canEdit={false} canUpload /> : <EmptyState art="no-access" title="This record can't be opened" hint={r.error} />}
    </div>
  );
}
