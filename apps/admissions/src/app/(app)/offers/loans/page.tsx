import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { savePartner, updateLoan } from "./actions";

export const metadata = { title: "Loans and EMI" };
export const dynamic = "force-dynamic";

type Partner = { id: number; name: string; kind: string; offer_text: string | null; referral_url: string | null; contact_email: string | null; min_amount: number | null; max_amount: number | null; is_active: boolean };
type Req = { id: number; ref_no: string; application_id: number; app_no: string | null; full_name: string; phone: string | null; programme: string | null; partner: string; partner_id: number;
  amount: number; tenure_months: number | null; status: string; partner_ref: string | null; created_at: string };
const KIND: [string, string][] = [["bank", "Bank"], ["nbfc", "Loan company (NBFC)"], ["emi", "Fee EMI company"]];
const STATES: [string, string][] = [["requested", "Asked"], ["shared", "Given to the partner"], ["in_review", "Partner checking"], ["approved", "Approved"], ["rejected", "Not approved"], ["disbursed", "Paid out"]];
const STATE = Object.fromEntries([...STATES, ["withdrawn", "Withdrawn"]]);

function PartnerFields({ p }: { p?: Partner }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div><label className={labelCls}>Name *</label><input name="name" required defaultValue={p?.name ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Kind</label><select name="kind" defaultValue={p?.kind ?? "nbfc"} className={inputCls}>{KIND.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls}>What they offer (shown to applicants)</label><input name="offer_text" maxLength={500} defaultValue={p?.offer_text ?? ""} placeholder="No-cost EMI up to 12 months" className={inputCls} /></div>
      <div><label className={labelCls}>Their referral link</label><input name="referral_url" defaultValue={p?.referral_url ?? ""} placeholder="https://" className={inputCls} /></div>
      <div><label className={labelCls}>Their contact email</label><input name="contact_email" type="email" defaultValue={p?.contact_email ?? ""} className={inputCls} /></div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className={labelCls}>From ₹</label><input name="min_amount" inputMode="numeric" defaultValue={p?.min_amount ?? ""} className={inputCls} /></div>
        <div><label className={labelCls}>Up to ₹</label><input name="max_amount" inputMode="numeric" defaultValue={p?.max_amount ?? ""} className={inputCls} /></div>
      </div>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_active" defaultChecked={p ? p.is_active : true} className="h-4 w-4 accent-cx-text" /> Show to applicants</label>
    </div>
  );
}

// Loan and EMI partners and the applicants who asked them (1056). No money passes through Admissions.
export default async function Loans() {
  const ctx = await requireOffice();
  const db = loose(ctx.db);
  const [{ data: ps }, { data: rs }] = await Promise.all([
    db.from("loan_partner").select("id, name, kind, offer_text, referral_url, contact_email, min_amount, max_amount, is_active").eq("org_id", ctx.org.id).order("name"),
    db.rpc("loan_requests", { p_org: ctx.org.id, p_partner: null }),
  ]);
  const partners = (ps ?? []) as Partner[];
  const reqs = (rs ?? []) as Req[];
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title="Loans and EMI" sub="Banks and loan companies you work with. Applicants with an offer can ask them; they deal with the applicant directly." />
      <Section title="Applicants who asked" flush>
        {reqs.length ? (
          <Table head={[{ label: "Applicant" }, { label: "Partner" }, { label: "Amount", right: true }, { label: "State" }, { label: "" }]}>
            {reqs.map((r) => (
              <tr key={r.id} className="align-top">
                <td className={td}><Link href={`/applications/${r.application_id}`} className={linkCls}>{r.full_name}</Link><span className="block text-[12px] text-cx-muted">{r.ref_no} · {r.programme ?? ""} · {fmtDate(r.created_at.slice(0, 10))}</span></td>
                <td className={td}>{r.partner}{r.partner_ref && <span className="block text-[12px] text-cx-muted">Their ref {r.partner_ref}</span>}</td>
                <td className={`${td} text-right tabular-nums`}>₹{r.amount.toLocaleString("en-IN")}{r.tenure_months ? <span className="block text-[12px] text-cx-muted">{r.tenure_months} months</span> : null}</td>
                <td className={td}>{STATE[r.status] ?? r.status}</td>
                <td className={td}>
                  {r.status !== "withdrawn" && ctx.isCounsellor && (
                    <ActionForm action={updateLoan} className="flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={r.id} />
                      <select name="status" defaultValue={r.status} aria-label="State" className={inputBase}>{STATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                      <input name="partner_ref" placeholder="Their ref" aria-label="Partner reference" className={`${inputBase} w-28`} />
                      <Submit className={btnGhost} pending="...">Save</Submit></ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nobody has asked yet.</Empty>}
      </Section>
      <Section title="Partners" flush>
        {partners.length ? (
          <ul className="divide-y divide-cx-line">
            {partners.map((p) => (
              <li key={p.id} className="px-5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13.5px] text-cx-text"><span className={p.is_active ? "font-medium" : "text-cx-faint"}>{p.name}</span> <span className="text-cx-muted">· {KIND.find(([k]) => k === p.kind)?.[1]}{p.offer_text ? ` · ${p.offer_text}` : ""}</span></p>
                  {ctx.isCounsellor && <a href={`/offers/loans/csv?partner=${p.id}`} className={btnGhost}>Referrals to send (CSV)</a>}
                </div>
                {ctx.isHead && <details className="mt-2"><summary className="cursor-pointer text-[13px] text-cx-link">Change</summary>
                  <ActionForm action={savePartner} className="mt-3 space-y-3"><PartnerFields p={p} /><Submit className={btnPrimary}>Save</Submit></ActionForm></details>}
              </li>
            ))}
          </ul>
        ) : <Empty>No partners yet. Add the banks or loan companies you work with.</Empty>}
      </Section>
      {ctx.isHead && <Section title="Add a partner"><ActionForm action={savePartner} reset className="space-y-3"><PartnerFields /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm></Section>}
    </div>
  );
}
