import { StudentName } from "@/ui/student-name";
import { headers } from "next/headers";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { getMyChildren } from "@/lib/data/analytics";
import { numParam } from "@/lib/utils";
import { createClient } from "@/lib/supabase/server";
import { Face, Btn, Choice, FilterBar, Input, PageHead } from "@/ui/parts";
import { FactBlocks, None, Records } from "@/components/student/record-list";
import { Items, NoChild, StudentPortfolio, type Share } from "@/components/portfolio/student-portfolio";
import { SECTIONS } from "@/components/portfolio/portfolio-view";
import { day } from "@/components/graduation/bits";
import type { PortfolioItem } from "@/app/dashboard/portfolio/actions";

const COLS = "id, student_id, section, title, organisation, started_on, ended_on, description, link_url, file_key, file_name, visibility, verified_at, verify_note";
const sectionLabel = Object.fromEntries(SECTIONS) as Record<string, string>;

// Student e-portfolio (0484): the student keeps it; school parents read it; staff read and verify what the student shows the institution.
export default async function PortfolioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const denied = await guardTab("/dashboard/portfolio");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  const supabase = await createClient();
  const sp = await searchParams;

  if (session.role === "student" && session.studentId) {
    const sid = session.studentId;
    const host = (await headers()).get("host") ?? "campustwin.org";
    const proto = host.startsWith("localhost") ? "http" : "https";
    const [{ data: items }, { data: shares }, { data: share }] = await Promise.all([
      supabase.schema("acad" as never).from("portfolio_item" as never).select(COLS).eq("student_id", sid).order("section").order("ended_on", { ascending: false, nullsFirst: true }).order("id", { ascending: false }),
      supabase.schema("acad" as never).from("portfolio_share" as never).select("id, token, label, expires_at, revoked_at, views").eq("student_id", sid).order("created_at", { ascending: false }).limit(30),
      supabase.rpc("my_alumni_share" as never),
    ]);
    const alumni = share as unknown as { on?: boolean; share_email?: boolean; share_phone?: boolean } | null;
    return (
      <StudentPortfolio studentId={sid} items={(items ?? []) as unknown as PortfolioItem[]} shares={(shares ?? []) as unknown as Share[]} shareBase={`${proto}://${host}/verify/portfolio/`}
        higherEd={session.school.higherEd} alumni={alumni?.on ? { email: !!alumni.share_email, phone: !!alumni.share_phone } : null} />
    );
  }

  if (session.role === "guardian") {
    const kids = await getMyChildren();
    if (!kids.length) return <div><PageHead title="Portfolio" /><NoChild /></div>;
    const wanted = numParam(sp.child);
    const child = kids.find((k) => k.id === wanted) ?? kids[0];
    const { data: items } = await supabase.schema("acad" as never).from("portfolio_item" as never).select(COLS).eq("student_id", child.id).order("section").order("ended_on", { ascending: false, nullsFirst: true });
    return (
      <div>
        <PageHead title="Portfolio"><Btn icon="printer" href={`/dashboard/portfolio/print?student=${child.id}`}>Print view</Btn></PageHead>
        {kids.length > 1 && <Choice label="Choose a child" items={kids.map((k) => ({ href: `/dashboard/portfolio?child=${k.id}`, label: k.full_name, active: k.id === child.id }))} />}
        <Items items={(items ?? []) as unknown as PortfolioItem[]} higherEd={session.school.higherEd} none={`${child.full_name} has not added anything yet. Only your child can add to it.`} />
      </div>
    );
  }

  // staff: one student's portfolio, or the items waiting to be verified
  const studentId = numParam(sp.student);
  if (studentId) {
    const [{ data: st }, { data: items }] = await Promise.all([
      supabase.from("student").select("id, full_name, admission_no").eq("id", studentId).maybeSingle(),
      supabase.schema("acad" as never).from("portfolio_item" as never).select(COLS).eq("student_id", studentId).order("section").order("ended_on", { ascending: false, nullsFirst: true }),
    ]);
    const back = { href: "/dashboard/portfolio", label: "Student portfolios" };
    if (!st) return <div><PageHead title="Portfolio" back={back} /><None art="not-found">Student not found. Pick the student again from the list.</None></div>;
    return (
      <div>
        <PageHead title={st.full_name} back={back}><Btn icon="printer" href={`/dashboard/portfolio/print?student=${st.id}`}>Print view</Btn></PageHead>
        <FactBlocks facts={[["Admission number", st.admission_no], ["Items kept private", "Not shown here"]]} />
        <Items items={(items ?? []) as unknown as PortfolioItem[]} higherEd={session.school.higherEd} verify none="Nothing to show." />
      </div>
    );
  }
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 60) : "";
  const [{ data: queue }, { data: found }] = await Promise.all([
    supabase.rpc("portfolio_to_verify" as never, { p_limit: 200 } as never),
    q ? supabase.from("student").select("id, full_name, admission_no, photo_path, gender").or(`full_name.ilike.%${q.replace(/[%,()]/g, " ")}%,admission_no.ilike.%${q.replace(/[%,()]/g, " ")}%`).eq("status", "active").order("full_name").limit(20) : Promise.resolve({ data: [] }),
  ]);
  const waiting = (queue ?? []) as unknown as { id: number; student_id: number; full_name: string; admission_no: string; section: string; title: string; organisation: string | null; updated_at: string }[];
  const students = (found ?? []) as unknown as { id: number; full_name: string; admission_no: string; photo_path: string | null; gender: string | null }[];
  return (
    <div>
      <PageHead title="Student portfolios" />
      <FilterBar label="Find a student" clear={q ? "/dashboard/portfolio" : null}>
        <form className="flex gap-2 max-sm:w-full" action="/dashboard/portfolio" role="search">
          <Input key={q} type="search" name="q" defaultValue={q} maxLength={60} aria-label="Name or admission number" placeholder="Name or admission number" className="h-9 sm:w-72!" />
          <Btn type="submit">Find</Btn>
        </form>
      </FilterBar>
      {q && (
        <div className="mb-9">
          <Records art="no-results" label="Students found" title="Students found" none="We couldn't find that student in your classes"
            columns={[{ label: "Student", width: "50%" }, { label: "Admission number" }]}
            rows={students.map((x) => ({ id: x.id, name: x.full_name, cells: [<span key="n" className="flex items-center gap-3"><Face name={x.full_name} photo={x.photo_path} gender={x.gender} size={28} />{x.full_name}</span>, x.admission_no], href: `/dashboard/portfolio?student=${x.id}` }))} />
        </div>
      )}
      <Records art="all-done" label="Waiting to be verified" title="Waiting to be verified" none="Nothing waiting"
        columns={[{ label: "Student", width: "22%" }, { label: "Admission number", wide: true }, { label: "Item", width: "26%" }, { label: "Section" }, { label: "Organisation", wide: true }, { label: "Changed on" }]}
        rows={waiting.map((w) => ({ id: w.id, name: `${w.full_name}, ${w.title}`, cells: [<StudentName key="n" id={w.student_id} name={w.full_name} />, w.admission_no, w.title, sectionLabel[w.section] ?? w.section, w.organisation ?? "", day(w.updated_at)], href: `/dashboard/portfolio?student=${w.student_id}` }))} />
    </div>
  );
}
