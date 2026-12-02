import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { APP_STATUS, appTone } from "@/lib/drive";
import { OFFER_STATUS } from "@/lib/offer";
import { PageHeader, Section, Empty, Status, inputBase, btnPrimary, linkCls } from "@/components/ui";

export const metadata = { title: "Search" };
export const dynamic = "force-dynamic";

// One box for the office: students, companies, applications and offers that match a name, roll number or company. Each list is the
// same scoped list the person already has (student_list, company_list, applications_list, offer_list), first 10 of each.
type Stu = { id: number; full_name: string; roll_number: string; programme: string | null; batch_year: number | null };
type Co = { id: number; name: string };
type App = { id: number; job_id: number; job: string; company: string; full_name: string; roll_number: string; status: string };
type Off = { id: number; full_name: string; roll_number: string; company: string; title: string; status: string };

export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const c = await getCtx();
  if (!(c.isStaff || c.isFaculty)) redirect("/home");
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const L = loose(c.db);
  const [st, co, ap, of] = q.length >= 2 ? await Promise.all([
    L.rpc("student_list", { p_org: c.org.id, p_q: q, p_programme: null, p_batch: null, p_status: null, p_campus: null, p_limit: 10, p_offset: 0 }),
    c.isStaff ? L.rpc("company_list", { p_org: c.org.id, p_status: null, p_q: q, p_limit: 10, p_offset: 0 }) : Promise.resolve({ data: [] }),
    L.rpc("applications_list", { p_org: c.org.id, p_status: null, p_job: null, p_drive: null, p_q: q, p_limit: 10, p_offset: 0 }),
    L.rpc("offer_list", { p_org: c.org.id, p_status: null, p_kind: null, p_company: null, p_q: q, p_batch: null, p_limit: 10, p_offset: 0 }),
  ]) : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const students = (st.data ?? []) as Stu[], companies = (co.data ?? []) as Co[], apps = (ap.data ?? []) as App[], offers = (of.data ?? []) as Off[];
  const none = q.length >= 2 && !students.length && !companies.length && !apps.length && !offers.length;
  const row = "flex min-h-11 items-center justify-between gap-3 px-5 py-2.5 text-[13.5px] hover:bg-cx-raised";
  return (
    <div className="max-w-[960px] space-y-4">
      <PageHeader title="Search" sub="Students, companies, applications and offers in one place." />
      <form className="flex gap-2">
        <input name="q" defaultValue={q} autoFocus placeholder="Name, roll number or company" aria-label="Search" className={inputBase + " h-10 min-w-0 flex-1"} />
        <button className={btnPrimary + " h-10"}>Search</button>
      </form>
      {q.length > 0 && q.length < 2 && <p className="text-[13px] text-cx-muted">Type at least 2 letters.</p>}
      {none && <Empty>Nothing matches &quot;{q}&quot;.</Empty>}
      {students.length > 0 && (
        <Section title="Students" flush right={<Link href={`/office/students?q=${encodeURIComponent(q)}`} className={linkCls}>All</Link>}>
          <ul className="divide-y divide-cx-line">{students.map((s) => (
            <li key={s.id}><Link href={`/office/students/${s.id}`} className={row}><span className="text-cx-text">{s.full_name} <span className="text-cx-muted">{s.roll_number}</span></span><span className="text-cx-muted">{[s.programme, s.batch_year].filter(Boolean).join(" ")}</span></Link></li>))}</ul>
        </Section>
      )}
      {companies.length > 0 && (
        <Section title="Companies" flush>
          <ul className="divide-y divide-cx-line">{companies.map((x) => (
            <li key={x.id}><Link href={`/office/companies/${x.id}`} className={row}><span className="text-cx-text">{x.name}</span></Link></li>))}</ul>
        </Section>
      )}
      {apps.length > 0 && (
        <Section title="Applications" flush right={<Link href={`/office/applications?q=${encodeURIComponent(q)}`} className={linkCls}>All</Link>}>
          <ul className="divide-y divide-cx-line">{apps.map((a) => (
            <li key={a.id}><Link href={`/office/jobs/${a.job_id}`} className={row}><span className="text-cx-text">{a.full_name} <span className="text-cx-muted">{a.roll_number} · {a.job} · {a.company}</span></span><Status tone={appTone(a.status)}>{APP_STATUS[a.status] ?? a.status}</Status></Link></li>))}</ul>
        </Section>
      )}
      {offers.length > 0 && (
        <Section title="Offers" flush right={<Link href={`/office/offers?q=${encodeURIComponent(q)}`} className={linkCls}>All</Link>}>
          <ul className="divide-y divide-cx-line">{offers.map((o) => (
            <li key={o.id}><Link href={`/office/offers/${o.id}`} className={row}><span className="text-cx-text">{o.full_name} <span className="text-cx-muted">{o.roll_number} · {o.company} · {o.title}</span></span><Status tone={OFFER_STATUS[o.status]?.tone ?? "off"}>{OFFER_STATUS[o.status]?.label ?? o.status}</Status></Link></li>))}</ul>
        </Section>
      )}
    </div>
  );
}
