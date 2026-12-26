import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { attach } from "@/lib/acad-db";
import { StaffGraduation, type Batch } from "@/components/graduation/staff-graduation";
import type { Convocation } from "@/components/graduation/convocation-panel";
import { StudentGraduation, type MyClearance, type MyEntry } from "@/components/graduation/student-graduation";
import type { AuditRow } from "@/app/dashboard/graduation/actions";
import { istToday } from "@/components/graduation/bits";
import type { NepStatus } from "@/app/dashboard/graduation/nep-actions";

// Graduation (colleges and universities, 0480-0485): degree audit, clearance (no dues) and convocation.
// Students see their own standing; the Registrar, exam cell and head run it; departments mark clearance.
export default async function GraduationPage({ searchParams }: { searchParams: Promise<{ tab?: string; batch?: string }> }) {
  const denied = await guardTab("/dashboard/graduation");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  if (!session.school.higherEd) return <EmptyState art="no-access" title="Graduation is for colleges and universities" hint="Schools promote and issue leaving certificates from Promotion." />;
  const supabase = await createClient();

  if (session.role === "student" && session.studentId) {
    const sid = session.studentId;
    const today = istToday();
    const [{ data: audit }, { data: clr }, { data: entry }, { data: nep }, { data: cert }] = await Promise.all([
      supabase.rpc("student_degree_audit" as never, { p_student: sid } as never),
      supabase.rpc("student_clearance" as never, { p_student: sid } as never),
      supabase.schema("acad" as never).from("convocation_entry" as never).select("id, degree_title, division, cgpa, rank, medal, seat_no, attendance, graduated_at, convocation:convocation_id(title, held_on, venue, choice_until, status)").eq("student_id", sid).maybeSingle(),
      // minor, honours, exits (0956): only when the programme switched something on
      supabase.rpc("student_nep_status" as never, { p_student: sid } as never),
      supabase.schema("acad" as never).from("degree_certificate" as never).select("number, issued_at, entry_id").eq("student_id", sid).not("entry_id", "is", null).order("id", { ascending: false }).limit(1).maybeSingle(),
    ]);
    return (
      <StudentGraduation audit={((audit ?? []) as unknown as AuditRow[])[0] ?? null} clearance={(clr ?? []) as unknown as MyClearance[]} entry={(entry ?? null) as unknown as MyEntry | null} today={today} certificate={(cert as unknown as { number: string } | null)?.number ?? null}
        nep={(nep ?? null) as unknown as NepStatus | null} />
    );
  }

  const [{ data: access }, { data: mine }, sp] = await Promise.all([
    supabase.rpc("grad_access" as never), supabase.rpc("clearance_my_depts" as never), searchParams]);
  const acc = (access ?? { admin: false, reader: false }) as { admin: boolean; reader: boolean };
  const marks = ((mine ?? []) as unknown as number[]).length > 0;
  if (!acc.reader && !marks) {
    return <EmptyState art="no-access" title="Nothing here for you yet" hint="Run by the Registrar and the exam cell. Departments see clearance once the Registrar names them." />;
  }
  const [{ data: batches }, { data: progs }, { data: classes }, { data: years }, { data: courses }, { data: convs }] = await Promise.all([
    supabase.schema("acad" as never).from("graduation_batch" as never).select("id, name, programme_id, class_id, academic_year_id").order("academic_year_id", { ascending: false }).order("name"),
    acc.reader ? supabase.from("programme" as never).select("id, code, name").order("code") : Promise.resolve({ data: [] }),
    acc.admin ? supabase.from("class").select("id, name, programme_id" as "id").not("programme_id" as never, "is", null).order("name") : Promise.resolve({ data: [] }),
    acc.admin ? supabase.from("academic_year").select("id, name, is_current").order("start_date", { ascending: false }) : Promise.resolve({ data: [] }),
    acc.admin ? supabase.schema("acad" as never).from("course" as never).select("id, code, name").order("code").limit(2000) : Promise.resolve({ data: [] }),
    acc.reader ? supabase.schema("acad" as never).from("convocation" as never).select("id, title, held_on, venue, choice_until, status, medals, medal_first_attempt, distinction_cgpa, first_cgpa, second_cgpa").order("held_on", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  const batchRows = (batches ?? []) as unknown as object[];
  await Promise.all([attach(supabase, batchRows, "programme_id", "programme", "programme", "code"), attach(supabase, batchRows, "class_id", "class", "class", "name"),
    attach(supabase, batchRows, "academic_year_id", "year", "academic_year", "name")]);
  const yearRows = (years ?? []) as unknown as { id: number; name: string; is_current: boolean }[];
  const batchList: Batch[] = ((batches ?? []) as unknown as { id: number; name: string; programme_id: number; programme: { code: string } | null; class: { name: string } | null; year: { name: string } | null }[])
    .map((b) => ({ id: b.id, name: b.name, programme_id: b.programme_id, programme: b.programme?.code ?? "", class_name: b.class?.name ?? "", year: b.year?.name ?? "" }));
  const sbatch = Number(sp.batch);
  return (
    <StaffGraduation admin={acc.admin} reader={acc.reader} marks={marks} batches={batchList}
      programmes={((progs ?? []) as unknown as { id: number; code: string; name: string }[]).map((p) => ({ id: p.id, label: `${p.code} ${p.name}` }))}
      classes={((classes ?? []) as unknown as { id: number; name: string; programme_id: number }[]).map((c) => ({ id: c.id, label: c.name, programme_id: c.programme_id }))}
      years={yearRows.map((y) => ({ id: y.id, label: y.name }))} currentYear={yearRows.find((y) => y.is_current)?.id ?? null}
      courses={((courses ?? []) as unknown as { id: number; code: string; name: string }[]).map((c) => ({ id: c.id, label: `${c.code} ${c.name}` }))}
      convocations={(convs ?? []) as unknown as Convocation[]} initialTab={sp.tab} initialBatch={Number.isFinite(sbatch) ? sbatch : undefined} />
  );
}
