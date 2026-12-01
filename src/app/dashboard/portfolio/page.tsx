import { headers } from "next/headers";
import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { getMyChildren } from "@/lib/data/analytics";
import { numParam } from "@/lib/utils";
import { createClient } from "@/lib/supabase/server";
import { AlumniShare } from "./alumni-share";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PortfolioEditor, type Share } from "@/components/portfolio/portfolio-editor";
import { PortfolioReadOnly } from "@/components/portfolio/portfolio-controls";
import { SECTIONS, type ViewItem } from "@/components/portfolio/portfolio-view";
import { day } from "@/components/graduation/bits";
import type { PortfolioItem } from "@/app/dashboard/portfolio/actions";

const COLS = "id, student_id, section, title, organisation, started_on, ended_on, description, link_url, file_key, file_name, visibility, verified_at, verify_note";
const toView = (rows: PortfolioItem[]): ViewItem[] => rows.map((i) => ({ ...i, has_file: !!i.file_key, verified: !!i.verified_at }));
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
      <div>
        <PageHeader title="My portfolio" description="Projects, certificates, achievements, clubs, internships, publications and skills, with proof."
          actions={<Link href={`/dashboard/portfolio/print?student=${sid}`} className="text-[13px] text-[#0b57d0] hover:underline">Print view</Link>} />
        <PortfolioEditor studentId={sid} items={(items ?? []) as unknown as PortfolioItem[]} shares={(shares ?? []) as unknown as Share[]}
          shareBase={`${proto}://${host}/verify/portfolio/`} higherEd={session.school.higherEd} />
        {alumni?.on && <div className="mt-5 max-w-xl"><AlumniShare email={!!alumni.share_email} phone={!!alumni.share_phone} /></div>}
      </div>
    );
  }

  if (session.role === "guardian") {
    const kids = await getMyChildren();
    if (!kids.length) return <div><PageHeader title="Portfolio" /><EmptyState title="No child is linked to your account" /></div>;
    const wanted = numParam(sp.child);
    const child = kids.find((k) => k.id === wanted) ?? kids[0];
    const { data: items } = await supabase.schema("acad" as never).from("portfolio_item" as never).select(COLS).eq("student_id", child.id).order("section").order("ended_on", { ascending: false, nullsFirst: true });
    return (
      <div>
        <PageHeader title="Portfolio" description="What your child has added to their portfolio. Only your child can change it."
          actions={<Link href={`/dashboard/portfolio/print?student=${child.id}`} className="text-[13px] text-[#0b57d0] hover:underline">Print view</Link>} />
        {kids.length > 1 && (
          <div className="mb-4 flex flex-wrap gap-1.5">{kids.map((k) => (
            <Link key={k.id} href={`/dashboard/portfolio?child=${k.id}`} className={`rounded-sm border px-3 py-1.5 text-[13px] ${k.id === child.id ? "border-ink-900 bg-[#e2e2e5] font-semibold text-ink-900" : "border-hair bg-surface text-ink-700"}`}>{k.full_name}</Link>
          ))}</div>
        )}
        <PortfolioReadOnly items={toView((items ?? []) as unknown as PortfolioItem[])} canVerify={false} empty={`${child.full_name} has not added anything yet.`} />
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
    if (!st) return <EmptyState art="no-results" title="Student not found" hint="Pick the student again from the list." />;
    return (
      <div>
        <PageHeader title={`Portfolio: ${st.full_name}`} description={`${st.admission_no}. Items the student keeps private are not shown.`}
          actions={<><Link href="/dashboard/portfolio" className="text-[13px] text-[#0b57d0] hover:underline">Waiting to verify</Link>
            <Link href={`/dashboard/portfolio/print?student=${st.id}`} className="text-[13px] text-[#0b57d0] hover:underline">Print view</Link></>} />
        <PortfolioReadOnly items={toView((items ?? []) as unknown as PortfolioItem[])} canVerify
          empty="Nothing to show: the student has not added anything, or keeps it private, or you don't look after this student." />
      </div>
    );
  }
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 60) : "";
  const [{ data: queue }, { data: found }] = await Promise.all([
    supabase.rpc("portfolio_to_verify" as never, { p_limit: 200 } as never),
    q ? supabase.from("student").select("id, full_name, admission_no").or(`full_name.ilike.%${q.replace(/[%,()]/g, " ")}%,admission_no.ilike.%${q.replace(/[%,()]/g, " ")}%`).eq("status", "active").order("full_name").limit(20) : Promise.resolve({ data: [] }),
  ]);
  const waiting = (queue ?? []) as unknown as { id: number; student_id: number; full_name: string; admission_no: string; section: string; title: string; organisation: string | null; updated_at: string }[];
  return (
    <div className="space-y-4">
      <PageHeader title="Student portfolios" description="Verify what students show the institution: projects, certificates, internships and more." />
      <Card>
        <CardHeader title="Open a student's portfolio" />
        <CardBody>
          <form className="flex flex-wrap gap-2" action="/dashboard/portfolio">
            <input name="q" defaultValue={q} placeholder="Name or admission number" className="h-9 w-72 rounded-sm border border-hair bg-surface px-3 text-[14px]" />
            <button className="h-9 rounded-sm border border-hair bg-panel px-3 text-[13px]">Find</button>
          </form>
          {q && <ul className="mt-3 divide-y divide-hair text-[13.5px]">
            {((found ?? []) as unknown as { id: number; full_name: string; admission_no: string }[]).map((s) => (
              <li key={s.id} className="py-1.5"><Link href={`/dashboard/portfolio?student=${s.id}`} className="text-[#0b57d0] hover:underline">{s.full_name}</Link> <span className="text-ink-500">{s.admission_no}</span></li>
            ))}
            {!(found ?? []).length && <li className="py-1.5 text-ink-500">No student found that you can open.</li>}
          </ul>}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Waiting to be verified" action={<span className="text-[13px] text-ink-500">{waiting.length}</span>} />
        <CardBody className="p-0">
          {waiting.length ? (
            <table className="w-full text-[13.5px]"><tbody>
              {waiting.map((w) => (
                <tr key={w.id} className="border-t border-hair first:border-t-0">
                  <td className="px-4 py-2"><Link href={`/dashboard/portfolio?student=${w.student_id}`} className="text-[#0b57d0] hover:underline">{w.full_name}</Link><div className="text-[12px] text-muted">{w.admission_no}</div></td>
                  <td className="px-4 py-2">{w.title}<div className="text-[12px] text-ink-500">{sectionLabel[w.section] ?? w.section}{w.organisation ? `, ${w.organisation}` : ""}</div></td>
                  <td className="px-4 py-2 text-right text-ink-500">{day(w.updated_at)}</td>
                </tr>
              ))}
            </tbody></table>
          ) : <p className="px-4 py-6 text-center text-[13.5px] text-ink-500">Nothing waiting from the students you look after.</p>}
        </CardBody>
      </Card>
    </div>
  );
}
