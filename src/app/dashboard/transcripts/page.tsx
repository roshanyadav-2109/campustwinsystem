import { guardTab } from "@/lib/access";
import { attachInvoices } from "@/lib/data/fee-invoice-link";
import { getSession } from "@/lib/session";
import { isExamsLead } from "@/lib/roles";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { attachRows, exam } from "@/lib/exam-db";
import { Transcripts, type Issued, type TRequest } from "@/components/courses/transcripts";

// Transcripts: the consolidated record of every semester, with a QR check anyone can scan.
export default async function TranscriptsPage() {
  const denied = await guardTab("/dashboard/transcripts");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  const supabase = await createClient();
  const [{ data }, { data: coe }, { data: reg }] = await Promise.all([
    exam(supabase).from("transcript_issue" as never).select("id, serial, issued_at, revoked_at, cgpa, student_id").order("issued_at", { ascending: false }).limit(50),
    supabase.rpc("signatory" as never, { p_type: "exams_head" } as never), supabase.rpc("signatory" as never, { p_type: "registrar" } as never)]);
  const [{ data: reqs }, { data: feeRow }] = await Promise.all([
    exam(supabase).from("transcript_request" as never).select("id, copies, purpose, sealed, status, created_at, delivery, address, note, student_id, invoice_id").order("created_at", { ascending: false }).limit(100),
    supabase.from("school").select("transcript_fee" as "id").eq("id", session.schoolId).maybeSingle()]);
  await Promise.all([attachRows(supabase, data ?? [], "student_id", "student", "student", "full_name, admission_no"),
    attachRows(supabase, reqs ?? [], "student_id", "student", "student", "full_name, admission_no")]);
  const signers = [((coe ?? []) as unknown as { title: string }[])[0]?.title ?? "Controller of Examinations", ((reg ?? []) as unknown as { title: string }[])[0]?.title ?? "Registrar"];
  return (
    <div className="space-y-4">
      <PageHeader title="Transcripts" description="Issue a student's transcript: every semester's counted grades, SGPA and CGPA, with a QR code that proves it is genuine." />
      <Transcripts canWaive={isExamsLead(session)} requests={(await attachInvoices(supabase, (reqs ?? []) as unknown as { invoice_id: number | null }[], "status")) as unknown as TRequest[]} fee={(feeRow as unknown as { transcript_fee: number | null } | null)?.transcript_fee ?? null} issued={(data ?? []) as unknown as Issued[]} signers={signers} verifyBase={`https://verify.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/`} />
    </div>
  );
}
