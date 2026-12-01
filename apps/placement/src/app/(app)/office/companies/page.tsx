import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { COMPANY_STATUS, COMPANY_TIER, INTERACTION_KIND, companyTone } from "@/lib/drive";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, inputBase, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { CompanyForm } from "@/components/company-form";
import { followUpDone, saveCompany, sweepCompanyFiles } from "./actions";

export const metadata = { title: "Companies" };
export const dynamic = "force-dynamic";

const PAGE = 50;
type Row = { id: number; name: string; sector: string | null; tier: string; status: string; contacts: number; drives: number; open_jobs: number; next_follow_up: string | null; total: number };
type Due = { id: number; company_id: number; company: string; kind: string; note: string; next_follow_up: string; overdue: boolean };

export default async function Companies({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const c = await requireOffice();
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 80);
  const status = sp.status && COMPANY_STATUS[sp.status] ? sp.status : null;
  const page = Math.max(0, Number(sp.page) || 0);
  const L = loose(c.db);
  const [list, due] = await Promise.all([
    L.rpc("company_list", { p_org: c.org.id, p_status: status, p_q: q || null, p_limit: PAGE, p_offset: page * PAGE }),
    L.rpc("followups_due", { p_org: c.org.id, p_days: 7 }),
    c.isStaff ? sweepCompanyFiles() : Promise.resolve(),
  ]);
  const rows = (list.data ?? []) as Row[];
  const total = rows[0]?.total ?? 0;
  const dues = (due.data ?? []) as Due[];
  const qs = (p: number) => `?${new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}), page: String(p) })}`;
  return (
    <div className="space-y-4">
      <PageHeader title="Companies" sub="Recruiters you work with: contacts, notes, follow-ups, MoUs and their history with you." />
      {dues.length > 0 && (
        <Section title="Follow-ups this week" flush>
          <ul className="divide-y divide-cx-line">
            {dues.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-[13.5px]">
                <span><Link href={`/office/companies/${d.company_id}`} className={linkCls}>{d.company}</Link>
                  <span className="text-cx-muted"> · {INTERACTION_KIND[d.kind] ?? d.kind}: {d.note}</span></span>
                <span className="flex items-center gap-3">
                  <Status tone={d.overdue ? "bad" : "warn"}>{d.overdue ? "Overdue " : "Due "}{fmtDate(d.next_follow_up)}</Status>
                  {c.isStaff && <ActionForm action={followUpDone}><input type="hidden" name="id" value={d.id} /><Submit className={btnQuiet} pending="Saving">Done</Submit></ActionForm>}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title={`Companies (${total})`} flush right={
        <form className="flex flex-wrap gap-2">
          <input name="q" defaultValue={q} placeholder="Name or sector" className={inputBase + " w-44"} />
          <select name="status" defaultValue={status ?? ""} className={inputBase}><option value="">Any status</option>{Object.entries(COMPANY_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <button className={btnGhost}>Filter</button>
        </form>}>
        {rows.length ? (
          <Table head={[{ label: "Company" }, { label: "Tier" }, { label: "Contacts", right: true }, { label: "Drives", right: true }, { label: "Open jobs", right: true }, { label: "Next follow-up" }, { label: "Status" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}><Link href={`/office/companies/${r.id}`} className={linkCls}>{r.name}</Link>{r.sector && <div className="text-[12.5px] text-cx-muted">{r.sector}</div>}</td>
                <td className={td}>{COMPANY_TIER[r.tier] ?? r.tier}</td>
                <td className={td + " text-right"}>{r.contacts}</td>
                <td className={td + " text-right"}>{r.drives}</td>
                <td className={td + " text-right"}>{r.open_jobs}</td>
                <td className={td}>{r.next_follow_up ? fmtDate(r.next_follow_up) : ""}</td>
                <td className={td}><Status tone={companyTone(r.status)}>{COMPANY_STATUS[r.status] ?? r.status}</Status></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{q || status ? "No company matches." : "No companies yet. Add the first one below."}</Empty>}
        {total > PAGE && (
          <div className="flex justify-between px-5 py-3 text-[13px]">
            {page > 0 ? <Link href={qs(page - 1)} className={linkCls}>Previous</Link> : <span />}
            {(page + 1) * PAGE < total ? <Link href={qs(page + 1)} className={linkCls}>Next</Link> : <span />}
          </div>
        )}
      </Section>
      {c.isStaff && (
        <Section title="Add a company" desc="Invite its HR people to the recruiter portal from the company page once it is added.">
          <CompanyForm action={saveCompany} submit="Add company" />
        </Section>
      )}
    </div>
  );
}
