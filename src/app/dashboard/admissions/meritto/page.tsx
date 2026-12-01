import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { MerittoQueue, type IntakeRow } from "@/components/admissions/meritto-queue";

// Admissions, Meritto: confirmed students pushed from Meritto, waiting for the office.
export default async function MerittoQueuePage() {
  const denied = await guardTab("/dashboard/admissions/meritto");
  if (denied) return denied;
  const supabase = await createClient();
  const [rows, classes] = await Promise.all([
    supabase.from("meritto_intake" as never).select("id, external_id, status, child_name, dob, phone, email, guardian_name, programme, campus, application_no, category, fee_amount, pay_ref, pay_date, class_id, problems, duplicate_enquiry, reject_reason, created_at")
      .order("created_at", { ascending: false }).limit(200),
    supabase.from("class").select("id, name").order("name"),
  ]);
  const list = (rows.data ?? []) as unknown as IntakeRow[];
  const dupIds = [...new Set(list.map((r) => r.duplicate_enquiry).filter((x): x is number => !!x))];
  const { data: dups } = dupIds.length ? await supabase.from("admission_enquiry").select("id, child_name, phone, status").in("id", dupIds) : { data: [] };
  return (
    <div className="space-y-5">
      <PageHeader title="From Meritto" description="Students confirmed in Meritto. Accept to add them to Admissions, where you admit them as usual."
        actions={<Link href="/dashboard/settings/meritto" className="text-[13px] font-medium text-gold-700">Meritto settings</Link>} />
      <MerittoQueue rows={list} classes={(classes.data ?? []) as { id: number; name: string }[]} dups={(dups ?? []) as { id: number; child_name: string; phone: string; status: string }[]} />
    </div>
  );
}
