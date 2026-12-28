import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, inputCls, labelCls, btnPrimary, btnGhost, type Tone } from "@/components/ui";
import { Panel } from "@/components/panel";
import { Student } from "@/components/people";
import { Letter, Logo, logoOf } from "@/components/dash/marks";
import { ActionForm, Submit } from "@/components/action-form";
import { savePartner, updateLoan } from "./actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneLoans } from "@/phone/offers/loans";

export const metadata = { title: "Loans and EMI" };
export const dynamic = "force-dynamic";

type Partner = { id: number; name: string; kind: string; offer_text: string | null; referral_url: string | null; contact_email: string | null; min_amount: number | null; max_amount: number | null; is_active: boolean };
type Req = { id: number; ref_no: string; application_id: number; app_no: string | null; full_name: string; phone: string | null; programme: string | null; partner: string; partner_id: number;
  amount: number; tenure_months: number | null; status: string; partner_ref: string | null; created_at: string };
const KIND: [string, string][] = [["bank", "Bank"], ["nbfc", "Loan company"], ["emi", "Fee EMI company"]];
const STATES: [string, string][] = [["requested", "Asked"], ["shared", "Given to the partner"], ["in_review", "Partner checking"], ["approved", "Approved"], ["rejected", "Not approved"], ["disbursed", "Paid out"]];
const STATE = Object.fromEntries([...STATES, ["withdrawn", "Withdrawn"]]);
const TONE: Record<string, Tone> = { requested: "info", shared: "violet", in_review: "warn", approved: "ok", rejected: "bad", disbursed: "ok" };
const Mark = ({ name }: { name: string }) => { const file = logoOf(name); return file ? <Logo file={file} size={28} /> : <Letter name={name} size={28} />; };
const Star = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

function PartnerFields({ p }: { p?: Partner }) {
  const id = (n: string) => `${n}-${p?.id ?? "new"}`;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div><label htmlFor={id("name")} className={labelCls}>Name<Star /></label><input id={id("name")} name="name" required defaultValue={p?.name ?? ""} className={inputCls} /></div>
      <div><label htmlFor={id("kind")} className={labelCls}>Kind</label><select id={id("kind")} name="kind" defaultValue={p?.kind ?? "nbfc"} className={inputCls}>{KIND.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div className="sm:col-span-2"><label htmlFor={id("offer")} className={labelCls}>What applicants see</label><input id={id("offer")} name="offer_text" maxLength={500} defaultValue={p?.offer_text ?? ""} placeholder="No-cost EMI up to 12 months" className={inputCls} /></div>
      <div><label htmlFor={id("url")} className={labelCls}>Their link</label><input id={id("url")} name="referral_url" defaultValue={p?.referral_url ?? ""} placeholder="https://" className={inputCls} /></div>
      <div><label htmlFor={id("email")} className={labelCls}>Their email</label><input id={id("email")} name="contact_email" type="email" defaultValue={p?.contact_email ?? ""} className={inputCls} /></div>
      <div><label htmlFor={id("min")} className={labelCls}>From ₹</label><input id={id("min")} name="min_amount" inputMode="numeric" defaultValue={p?.min_amount ?? ""} className={inputCls} /></div>
      <div><label htmlFor={id("max")} className={labelCls}>Up to ₹</label><input id={id("max")} name="max_amount" inputMode="numeric" defaultValue={p?.max_amount ?? ""} className={inputCls} /></div>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text sm:col-span-2"><input type="checkbox" name="is_active" defaultChecked={p ? p.is_active : true} className="h-4 w-4 accent-[#1f74dd]" /> Show to applicants</label>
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
  const addPartner = ctx.isHead ? (
    <Panel button="Add partner" title="Add partner" className={btnPrimary}>
      <ActionForm action={savePartner} reset className="space-y-4"><PartnerFields /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
    </Panel>
  ) : null;
  const update = (r: Req) => ctx.isCounsellor && r.status !== "withdrawn" && (
    <Panel button="Update" title={r.full_name} label={`Update ${r.full_name}'s request`}>
      <p className="mb-4 rounded-md bg-[#f6f7fb] px-3 py-2 text-[13.5px]">{r.partner}, ₹{r.amount.toLocaleString("en-IN")}{r.tenure_months ? `, ${r.tenure_months} months` : ""}</p>
      <ActionForm action={updateLoan} className="space-y-4"><input type="hidden" name="id" value={r.id} />
        <div><label htmlFor={`st${r.id}`} className={labelCls}>State</label><select id={`st${r.id}`} name="status" defaultValue={r.status} className={inputCls}>{STATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor={`ref${r.id}`} className={labelCls}>Their reference number</label><input id={`ref${r.id}`} name="partner_ref" className={inputCls} /></div>
        <Submit className={btnPrimary} pending="Saving">Save</Submit></ActionForm>
    </Panel>
  );
  const actions = (p: Partner) => (
    <>
      {!p.is_active && <Chip tone="off">Hidden</Chip>}
      {ctx.isCounsellor && <a href={`/offers/loans/csv?partner=${p.id}`} className={btnGhost}>Download referrals</a>}
      {ctx.isHead && (
        <Panel button="Change" title={p.name} label={`Change ${p.name}`}>
          <ActionForm action={savePartner} className="space-y-4"><PartnerFields p={p} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
        </Panel>
      )}
    </>
  );
  const state = (r: Req) => <Chip tone={TONE[r.status] ?? "off"}>{STATE[r.status] ?? r.status}</Chip>;
  const phone = await onPhone();
  return (
    <div className="space-y-4">
      <PageHeader title="Loans and EMI">{addPartner}</PageHeader>
      {phone && (reqs.length > 0 || partners.length > 0) ? (
        <PhoneLoans reqs={reqs} partners={partners} state={state} update={update} actions={actions} mark={(name) => <Mark name={name} />} kind={(p) => KIND.find(([k]) => k === p.kind)?.[1] ?? ""} />
      ) : <>
      <Section title="Applicants who asked" flush>
        {reqs.length ? (
          <Table head={[{ label: "Applicant" }, { label: "Partner", hide: true }, { label: "Amount", hide: true }, { label: "Asked on", hide: true }, { label: "State" }, ...(ctx.isCounsellor ? [{ label: <span className="sr-only">Update</span>, right: true }] : [])]}>
            {reqs.map((r) => (
              <tr key={r.id}>
                <td className={td}><Student href={`/applications/${r.application_id}`} name={r.full_name} small={r.programme ?? r.ref_no} /></td>
                <td className={tdHide}><span className="flex items-center gap-2.5"><Mark name={r.partner} /><span>{r.partner}{r.partner_ref && <span className="block text-[12px] text-cx-muted">Their number {r.partner_ref}</span>}</span></span></td>
                <td className={`${tdHide} tabular-nums`}>₹{r.amount.toLocaleString("en-IN")}{r.tenure_months ? <span className="block text-[12px] text-cx-muted">{r.tenure_months} months</span> : null}</td>
                <td className={tdHide}>{fmtDate(r.created_at.slice(0, 10))}<span className="block text-[12px] text-cx-muted">{r.ref_no}</span></td>
                <td className={td}>{state(r)}</td>
                {ctx.isCounsellor && (
                  <td className={`${td} text-right`}>
                    {update(r)}
                  </td>
                )}
              </tr>
            ))}
          </Table>
        ) : <Empty>Nobody has asked yet</Empty>}
      </Section>
      <Section title="Partners" flush>
        {partners.length ? (
          <ul className="divide-y divide-cx-line">
            {partners.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <span className="flex min-w-0 flex-1 basis-[240px] items-center gap-3">
                  <Mark name={p.name} />
                  <span className="min-w-0"><span className="block text-[13.5px] font-medium">{p.name}</span><span className="block text-[12.5px] text-cx-muted">{KIND.find(([k]) => k === p.kind)?.[1]}</span>{p.offer_text && <span className="block break-words text-[12.5px] text-cx-text-2">{p.offer_text}</span>}</span>
                </span>
                <span className="flex flex-wrap items-center gap-2.5">
                  {actions(p)}
                </span>
              </li>
            ))}
          </ul>
        ) : <Empty>No partners yet</Empty>}
      </Section>
      </>}
    </div>
  );
}
