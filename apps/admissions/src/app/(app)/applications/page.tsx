import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { APP_STATUS } from "@/lib/portal";
import { phoneText, when } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost, linkCls, kpiStrip, Kpi } from "@/components/ui";

export const metadata = { title: "Applications" };
export const dynamic = "force-dynamic";

type Row = { id: number; app_no: string; full_name: string | null; phone: string | null; category: string | null; status: string; submitted_at: string | null;
  last_exam_pct: number | null; result_awaited: boolean; fee_status: string | null; docs_ok: boolean | null; p1: { code: string } | null; form: { name: string } | null };
const PAGE = 50;
const SHOW = ["submitted", "returned", "under_review", "verified", "rejected", "withdrawn"];

// Submitted applications (drafts stay with the applicant). Row security: heads and unlimited roles all, others by first choice.
export default async function Applications({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; p?: string }> }) {
  const ctx = await requireOffice();
  const sp = await searchParams;
  const page = Math.max(0, Number(sp.p ?? 0) || 0);
  const db = loose(ctx.db);
  const { data: cyc } = await db.from("cycle").select("id, name").eq("org_id", ctx.org.id).eq("is_current", true).maybeSingle();
  const cycle = cyc as { id: number; name: string } | null;
  let q = db.from("application").select("id, app_no, full_name, phone, category, status, submitted_at, last_exam_pct, result_awaited, fee_status, docs_ok, p1:programme!application_programme1_id_fkey(code), form:form!application_form_id_fkey(name)")
    .eq("org_id", ctx.org.id).neq("status", "draft");
  if (cycle) q = q.eq("cycle_id", cycle.id);
  if (sp.status && SHOW.includes(sp.status)) q = q.eq("status", sp.status);
  const term = (sp.q ?? "").replace(/[%,()*\\]/g, " ").trim().slice(0, 60);
  if (term) q = q.or(`full_name.ilike.%${term}%,app_no.ilike.%${term}%`);
  const [{ data }, { data: counts }] = await Promise.all([
    q.order("submitted_at", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).range(page * PAGE, page * PAGE + PAGE),
    db.from("application").select("status").eq("org_id", ctx.org.id).neq("status", "draft").eq("cycle_id", cycle?.id ?? -1),
  ]);
  const rows = (data ?? []) as Row[];
  const list = rows.slice(0, PAGE);
  const n = (s: string) => ((counts ?? []) as { status: string }[]).filter((r) => r.status === s).length;
  const qs = (k: number) => { const u = new URLSearchParams(); if (sp.status) u.set("status", sp.status); if (sp.q) u.set("q", sp.q); if (k) u.set("p", String(k)); const s = u.toString(); return "/applications" + (s ? "?" + s : ""); };
  return (
    <div>
      <PageHeader title="Applications" sub={cycle ? `Admission cycle ${cycle.name}` : undefined} />
      <div className={kpiStrip}>
        <Kpi label="Waiting to be checked" value={n("submitted")} />
        <Kpi label="Being checked" value={n("under_review")} />
        <Kpi label="Returned to applicant" value={n("returned")} />
        <Kpi label="Checked" value={n("verified")} />
      </div>
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/applications">
        <div><label htmlFor="q" className="mb-1 block text-[12px] text-cx-muted">Search</label><input id="q" name="q" defaultValue={sp.q ?? ""} maxLength={60} placeholder="Name or number" className={`${inputBase} w-48`} /></div>
        <div><label htmlFor="status" className="mb-1 block text-[12px] text-cx-muted">Status</label>
          <select id="status" name="status" defaultValue={sp.status ?? ""} className={inputBase}><option value="">All</option>{SHOW.map((s) => <option key={s} value={s}>{APP_STATUS[s]}</option>)}</select></div>
        <button className={btnGhost}>Show</button>
      </form>
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Applicant" }, { label: "Programme" }, { label: "Category" }, { label: "Marks", right: true }, { label: "Status" }, { label: "Fee" }, { label: "Documents" }, { label: "Sent" }]}>
            {list.map((r) => (
              <tr key={r.id}>
                <td className={td}><Link href={`/applications/${r.id}`} className={linkCls}>{r.full_name ?? "Unnamed"}</Link><span className="block text-[12.5px] text-cx-muted">{r.app_no} · {phoneText(r.phone)}</span></td>
                <td className={td}>{r.p1?.code ?? ""}<span className="block text-[12.5px] text-cx-muted">{r.form?.name ?? ""}</span></td>
                <td className={`${td} uppercase`}>{r.category ?? ""}</td>
                <td className={`${td} text-right tabular-nums`}>{r.result_awaited ? "Awaited" : r.last_exam_pct != null ? `${r.last_exam_pct}%` : ""}</td>
                <td className={td}>{APP_STATUS[r.status] ?? r.status}</td>
                <td className={td}>{r.fee_status === "paid" ? "Paid" : r.fee_status === "waived" ? "Waived" : r.fee_status === "none" ? "No fee" : "Unpaid"}</td>
                <td className={td}>{r.docs_ok ? "Complete" : "Not complete"}</td>
                <td className={`${td} whitespace-nowrap`}>{when(r.submitted_at)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No applications yet. Open an application form in Set-up, Application forms, and share the portal link.</Empty>}
      </Section>
      <div className="mt-3 flex gap-2">
        {page > 0 && <Link href={qs(page - 1)} className={btnGhost}>Newer</Link>}
        {rows.length > PAGE && <Link href={qs(page + 1)} className={btnGhost}>Older</Link>}
      </div>
    </div>
  );
}
