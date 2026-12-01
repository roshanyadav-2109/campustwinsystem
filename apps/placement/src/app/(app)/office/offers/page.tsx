import Link from "next/link";
import { getCtx } from "@/lib/context";
import { redirect } from "next/navigation";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { BREAKUP, OFFER_KIND, OFFER_STATUS, lpa } from "@/lib/offer";
import { PageHeader, Section, Empty, Table, td, Status, inputCls, inputBase, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { recordOffer } from "./actions";

export const metadata = { title: "Offers" };
export const dynamic = "force-dynamic";

type Row = { id: number; student_id: number; full_name: string; roll_number: string; programme: string | null; batch_year: number | null; company: string;
  kind: string; title: string; ctc_total: number | null; offered_on: string; accept_by: string | null; status: string; verified: boolean; has_letter: boolean; policy_ok: boolean; total: number };
const PAGE = 50;

export default async function Offers({ searchParams }: { searchParams: Promise<{ status?: string; kind?: string; q?: string; batch?: string; company?: string; page?: string; new?: string; application?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  if (!ctx.isStaff && !ctx.isFaculty) redirect("/home");
  const { db, org, isStaff, readOnly } = ctx;
  const l = loose(db);
  const page = Math.max(0, Number(sp.page) || 0);
  const status = sp.status && OFFER_STATUS[sp.status] ? sp.status : null;
  const kind = sp.kind && OFFER_KIND[sp.kind] ? sp.kind : null;
  const batch = Number(sp.batch) || null;
  const company = Number(sp.company) || null;
  const q = (sp.q ?? "").trim().slice(0, 60) || null;
  const [{ data }, { data: cos }] = await Promise.all([
    l.rpc("offer_list", { p_org: org.id, p_status: status, p_kind: kind, p_company: company, p_q: q, p_batch: batch, p_limit: PAGE, p_offset: page * PAGE }),
    l.from("company").select("id, name").eq("org_id", org.id).neq("status", "blacklisted").order("name").limit(1000),
  ]);
  const rows = (data ?? []) as Row[];
  const total = rows[0]?.total ?? 0;
  const companies = (cos ?? []) as { id: number; name: string }[];
  const qs = (p: number) => `/office/offers?${new URLSearchParams({ ...(status ? { status } : {}), ...(kind ? { kind } : {}), ...(q ? { q } : {}), ...(batch ? { batch: String(batch) } : {}), ...(company ? { company: String(company) } : {}), page: String(p) })}`;
  const showForm = isStaff && !readOnly && (sp.new || sp.application);

  return (
    <div className="max-w-[1200px] space-y-4">
      <PageHeader title="Offers" sub="Every offer, PPO and internship offer, with the policy check that applied. Students accept or decline in their own login.">
        {isStaff && !readOnly && !showForm && <Link className={btnPrimary} href="/office/offers?new=1">Record an offer</Link>}
        <Link className={btnGhost} href="/office/internships">Internships</Link>
      </PageHeader>

      {showForm && (
        <Section title="Record an offer" desc="From a drive, open the application and record the offer there; here you can also record an off-campus offer or a direct PPO (a note is required).">
          <ActionForm action={recordOffer} className="space-y-4">
            {sp.application && /^\d+$/.test(sp.application) ? <input type="hidden" name="application" value={sp.application} /> : (
              <div className="grid gap-3 md:grid-cols-3">
                <div><label className={labelCls} htmlFor="or">Student roll number</label><input id="or" name="roll" required maxLength={40} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="oc">Company</label>
                  <select id="oc" name="company" required className={inputCls}><option value="">Choose</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                <div><label className={labelCls} htmlFor="ok">Kind</label>
                  <select id="ok" name="kind" className={inputCls}>{Object.entries(OFFER_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              </div>
            )}
            <div className="grid gap-3 md:grid-cols-4">
              <div className="md:col-span-2"><label className={labelCls} htmlFor="ot">Role / title{sp.application ? " (empty = the job title)" : ""}</label><input id="ot" name="title" required={!sp.application} maxLength={150} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="octc">Total CTC per year (Rs; stipend per month for an internship)</label><input id="octc" name="ctc" inputMode="numeric" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="ol">Location</label><input id="ol" name="location" maxLength={150} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="oo">Offered on</label><input id="oo" name="offered_on" type="date" defaultValue={todayIST()} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="oa">Accept by</label><input id="oa" name="accept_by" type="date" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="oj">Joining date</label><input id="oj" name="joining" type="date" className={inputCls} /></div>
            </div>
            <details className="rounded-md border border-cx-line px-4 py-3">
              <summary className="cursor-pointer text-[13.5px] font-medium text-cx-text">CTC breakup (optional)</summary>
              <div className="mt-3 grid gap-3 md:grid-cols-4">
                {BREAKUP.map(([k, v]) => <div key={k}><label className={labelCls} htmlFor={`b_${k}`}>{v}</label><input id={`b_${k}`} name={`b_${k}`} inputMode="numeric" className={inputCls} /></div>)}
                <div className="md:col-span-4"><label className={labelCls} htmlFor="b_benefits">Benefits</label><input id="b_benefits" name="b_benefits" maxLength={500} className={inputCls} /></div>
              </div>
            </details>
            <div><label className={labelCls} htmlFor="on">Note {sp.application ? "(optional)" : "(where this offer came from)"}</label><input id="on" name="note" maxLength={1000} className={inputCls} /></div>
            <div className="flex gap-2"><Submit className={btnPrimary}>Record offer</Submit><Link className={btnGhost} href="/office/offers">Cancel</Link></div>
          </ActionForm>
        </Section>
      )}

      <form className="flex flex-wrap items-end gap-2">
        <div><label className={labelCls} htmlFor="fq">Search</label><input id="fq" name="q" defaultValue={q ?? ""} placeholder="Name, roll or company" className={`${inputBase} w-56`} /></div>
        <div><label className={labelCls} htmlFor="fs">State</label><select id="fs" name="status" defaultValue={status ?? ""} className={inputBase}><option value="">All</option>{Object.entries(OFFER_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
        <div><label className={labelCls} htmlFor="fk">Kind</label><select id="fk" name="kind" defaultValue={kind ?? ""} className={inputBase}><option value="">All</option>{Object.entries(OFFER_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label className={labelCls} htmlFor="fc">Company</label><select id="fc" name="company" defaultValue={company ?? ""} className={`${inputBase} w-44`}><option value="">All</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div><label className={labelCls} htmlFor="fb">Batch</label><input id="fb" name="batch" inputMode="numeric" defaultValue={batch ?? ""} className={`${inputBase} w-20`} /></div>
        <button className={btnGhost}>Show</button>
      </form>

      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Student" }, { label: "Company and role" }, { label: "CTC", right: true }, { label: "Offered" }, { label: "State" }, { label: "Checks" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}><Link className={linkCls} href={`/office/offers/${r.id}`}>{r.full_name}</Link> <span className="text-cx-faint">{r.roll_number}</span><div className="text-[12px] text-cx-muted">{r.programme} {r.batch_year}</div></td>
                <td className={td}>{r.company}<div className="text-[12px] text-cx-muted">{r.title} · {OFFER_KIND[r.kind]}</div></td>
                <td className={`${td} text-right tabular-nums`}>{r.kind === "internship" ? `${lpa(r.ctc_total)}/month` : lpa(r.ctc_total)}</td>
                <td className={td}>{fmtDate(r.offered_on)}{r.status === "issued" && r.accept_by && <div className="text-[12px] text-cx-muted">accept by {fmtDate(r.accept_by)}</div>}</td>
                <td className={td}><Status tone={OFFER_STATUS[r.status]?.tone ?? "off"}>{OFFER_STATUS[r.status]?.label ?? r.status}</Status></td>
                <td className={td}><span className="text-[12.5px] text-cx-muted">{[r.verified ? "verified" : null, r.has_letter ? "letter" : null, r.policy_ok ? null : "policy said no at issue"].filter(Boolean).join(" · ")}</span></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No offers match.</Empty>}
        {total > PAGE && (
          <div className="flex items-center justify-between border-t border-cx-line px-5 py-3 text-[13px] text-cx-muted">
            <span>{page * PAGE + 1} to {Math.min(total, (page + 1) * PAGE)} of {total}</span>
            <span className="flex gap-2">{page > 0 && <Link className={btnGhost} href={qs(page - 1)}>Previous</Link>}{(page + 1) * PAGE < total && <Link className={btnGhost} href={qs(page + 1)}>Next</Link>}</span>
          </div>
        )}
      </Section>
    </div>
  );
}
