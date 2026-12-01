import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { APP_STATUS, appTone } from "@/lib/drive";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, inputBase, btnGhost } from "@/components/ui";

export const metadata = { title: "Applications" };
export const dynamic = "force-dynamic";

const PAGE = 100;
type Row = { id: number; job_id: number; job: string; company: string; drive_id: number | null; student_id: number; full_name: string; roll_number: string;
  programme: string | null; status: string; applied_at: string; total: number };

// Every application the person may see (coordinators: their companies or students in scope; faculty: their students).
export default async function Applications({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; drive?: string; job?: string; page?: string }> }) {
  const c = await getCtx();
  if (!(c.isStaff || c.isFaculty)) redirect("/home");
  const sp = await searchParams;
  const status = sp.status && APP_STATUS[sp.status] ? sp.status : null;
  const q = (sp.q ?? "").slice(0, 80);
  const drive = Number(sp.drive) || null, job = Number(sp.job) || null;
  const page = Math.max(0, Number(sp.page) || 0);
  const { data } = await loose(c.db).rpc("applications_list", { p_org: c.org.id, p_status: status, p_job: job, p_drive: drive, p_q: q || null, p_limit: PAGE, p_offset: page * PAGE });
  const rows = (data ?? []) as Row[];
  const total = rows[0]?.total ?? 0;
  const qs = (p: number) => `?${new URLSearchParams({ ...(status ? { status } : {}), ...(q ? { q } : {}), ...(drive ? { drive: String(drive) } : {}), ...(job ? { job: String(job) } : {}), page: String(p) })}`;
  return (
    <div className="space-y-4">
      <PageHeader title="Applications" sub={drive ? <Link href={`/office/drives/${drive}`} className="hover:underline">For one drive</Link> : "Every drive and job."} />
      <Section title={`Applications (${total})`} flush right={
        <form className="flex flex-wrap gap-2">
          {drive && <input type="hidden" name="drive" value={drive} />}
          {job && <input type="hidden" name="job" value={job} />}
          <input name="q" defaultValue={q} placeholder="Name or roll number" className={inputBase + " w-44"} />
          <select name="status" defaultValue={status ?? ""} className={inputBase}><option value="">Every status</option>{Object.entries(APP_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <button className={btnGhost}>Filter</button>
        </form>}>
        {rows.length ? (
          <Table head={[{ label: "Student" }, { label: "Job" }, { label: "Company" }, { label: "Applied" }, { label: "Status" }]}>
            {rows.map((a) => (
              <tr key={a.id}>
                <td className={td}>{a.roll_number} {a.full_name}{a.programme && <div className="text-[12px] text-cx-muted">{a.programme}</div>}</td>
                <td className={td}><Link href={`/office/jobs/${a.job_id}`} className={linkCls}>{a.job}</Link></td>
                <td className={td}>{a.drive_id ? <Link href={`/office/drives/${a.drive_id}`} className="hover:underline">{a.company}</Link> : a.company}</td>
                <td className={td}>{fmtDate(a.applied_at.slice(0, 10))}</td>
                <td className={td}><Status tone={appTone(a.status)}>{APP_STATUS[a.status]}</Status></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No applications match.</Empty>}
        {total > PAGE && (
          <div className="flex justify-between px-5 py-3 text-[13px]">
            {page > 0 ? <Link href={qs(page - 1)} className={linkCls}>Previous</Link> : <span />}
            {(page + 1) * PAGE < total ? <Link href={qs(page + 1)} className={linkCls}>Next</Link> : <span />}
          </div>
        )}
      </Section>
    </div>
  );
}
