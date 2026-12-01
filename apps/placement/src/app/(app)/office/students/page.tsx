import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { sweepSoon } from "@/lib/r2-queue";
import { STATUS_LABEL, STATUS_TONE, show } from "@/lib/student";
import { PageHeader, Section, Status, Empty, Table, td, btnGhost, inputBase, linkCls } from "@/components/ui";
import { StudentCodes } from "@/components/student-codes";
import { issueCodes } from "./actions";

export const metadata = { title: "Students" };
const PAGE = 50;

type Row = { id: number; roll_number: string; full_name: string; programme: string | null; branch: string | null; batch_year: number | null; campus: string | null;
  department: string | null; cgpa: number | null; active_backlogs: number; status: string; verified_via: string | null; linked: boolean; pending_requests: number; total: number };

export default async function Students({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await getCtx();
  if (!ctx.isStaff && !ctx.isFaculty) redirect("/home");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const batch = Number(sp.batch) || null;
  const [{ data }, { data: facets }] = await Promise.all([
    loose(ctx.db).rpc("student_list", { p_org: ctx.org.id, p_q: sp.q || null, p_programme: sp.programme || null, p_batch: batch,
      p_status: sp.status || null, p_campus: sp.campus || null, p_limit: PAGE, p_offset: (page - 1) * PAGE }),
    loose(ctx.db).rpc("student_facets", { p_org: ctx.org.id }),
  ]);
  if (ctx.isStaff) await sweepSoon(ctx.db, ctx.org.id);
  const rows = (data ?? []) as Row[];
  const total = rows[0]?.total ?? 0;
  const f = (facets ?? {}) as { programmes?: string[]; batches?: number[]; campuses?: string[] };
  const table = (
      <Table head={[{ label: "" }, { label: "Student" }, { label: "Programme" }, { label: "Batch" }, { label: "CGPA", right: true }, { label: "Backlogs", right: true }, { label: "Status" }, { label: "Login" }]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}>{ctx.isStaff && !ctx.readOnly && !r.linked && <input type="checkbox" name="student" value={r.id} aria-label={`Choose ${r.full_name}`} />}</td>
                  <td className={td}><Link href={`/office/students/${r.id}`} className={linkCls}>{r.full_name}</Link><div className="text-[12px] text-cx-muted">{r.roll_number}{r.pending_requests ? ` · ${r.pending_requests} request${r.pending_requests > 1 ? "s" : ""}` : ""}</div></td>
                  <td className={td}>{show(r.programme)}{r.branch ? <div className="text-[12px] text-cx-muted">{r.branch}</div> : null}</td>
                  <td className={td}>{show(r.batch_year)}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.cgpa === null ? "—" : Number(r.cgpa).toFixed(2)}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.active_backlogs}</td>
                  <td className={td}><Status tone={STATUS_TONE[r.status] ?? "off"}>{STATUS_LABEL[r.status] ?? r.status}</Status></td>
                  <td className={td}>{r.linked ? "Linked" : <span className="text-cx-muted">Not yet</span>}</td>
                </tr>
              ))}
            </Table>
  );
  const qs = (p: number) => { const u = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]); u.set("page", String(p)); return `?${u}`; };

  return (
    <div>
      <PageHeader title="Students" sub={`${total} in your scope`}>
        {ctx.isStaff && !ctx.readOnly && <Link href="/office/students/new" className={linkCls}>Add a student</Link>}
        {ctx.isStaff && !ctx.readOnly && <Link href="/office/import" className={linkCls}>Import</Link>}
        <Link href="/office/students/review" className={linkCls}>Checks and requests</Link>
        {ctx.isHead && <Link href="/office/students/settings" className={linkCls}>Settings</Link>}
      </PageHeader>
      <form className="mb-4 flex flex-wrap gap-2" role="search">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Name, roll number or email" aria-label="Search" className={`${inputBase} w-60`} />
        <select name="programme" defaultValue={sp.programme ?? ""} aria-label="Programme" className={inputBase}>
          <option value="">All programmes</option>{(f.programmes ?? []).map((p) => <option key={p}>{p}</option>)}
        </select>
        <select name="batch" defaultValue={sp.batch ?? ""} aria-label="Batch" className={inputBase}>
          <option value="">All batches</option>{(f.batches ?? []).map((b) => <option key={b}>{b}</option>)}
        </select>
        {(f.campuses ?? []).length > 1 && (
          <select name="campus" defaultValue={sp.campus ?? ""} aria-label="Campus" className={inputBase}>
            <option value="">All campuses</option>{(f.campuses ?? []).map((c) => <option key={c}>{c}</option>)}
          </select>
        )}
        <select name="status" defaultValue={sp.status ?? ""} aria-label="Status" className={inputBase}>
          <option value="">Any status</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className={btnGhost}>Filter</button>
      </form>
      <Section flush>
        {rows.length === 0 ? <div className="p-5"><Empty>No students match. Import a list or add students one by one.</Empty></div> : (
          ctx.isStaff && !ctx.readOnly ? <StudentCodes action={issueCodes}>{table}</StudentCodes> : table
        )}
      </Section>
      {total > PAGE && (
        <div className="mt-3 flex items-center gap-3 text-[13px] text-cx-text-2">
          {page > 1 && <Link href={qs(page - 1)} className={linkCls}>Previous</Link>}
          <span>Page {page} of {Math.ceil(total / PAGE)}</span>
          {page * PAGE < total && <Link href={qs(page + 1)} className={linkCls}>Next</Link>}
        </div>
      )}
    </div>
  );
}
