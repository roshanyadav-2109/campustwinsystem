import Link from "next/link";
import { feeCtx, MODES, campusCatalog, loanAllowed } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, inr, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, inputCls, labelCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { collect } from "../actions";
import { Remember, RequireWhen, ShowWhen } from "@/components/remember";

export const metadata = { title: "Collect fees" };

export default async function Collect({ searchParams }: { searchParams: Promise<{ q?: string; payer?: string; student?: string }> }) {
  const { db, org, books } = await feeCtx("collect");
  const sp = await searchParams;
  const l = loose(db);
  const q = (sp.q ?? "").trim().replace(/[%_,()\\"*:]/g, " ").trim().slice(0, 60);
  let payerId = /^\d+$/.test(sp.payer ?? "") ? Number(sp.payer) : null;
  // a CampusTwin student (the office's old Collect link, 0867): that student's payer in these books
  if (!payerId && /^\d{1,15}$/.test(sp.student ?? "")) {
    const { data } = await l.from("payer").select("id").eq("org_id", org.id).eq("campus_student_id", Number(sp.student)).maybeSingle();
    payerId = (data as { id: number } | null)?.id ?? null;
  }

  let found: { id: number; admission_no: string; name: string; class_key: string | null }[] = [];
  if (q && !payerId) {
    const { data } = await l.from("payer").select("id, admission_no, name, class_key").eq("org_id", org.id).eq("status", "active").or(`name.ilike.%${q}%,admission_no.ilike.%${q}%`).order("name").limit(20);
    found = data ?? [];
    // one person found (or an exact admission number): open their dues straight away
    const exact = found.filter((f) => f.admission_no.toLowerCase() === q.toLowerCase());
    if (found.length === 1 || exact.length === 1) payerId = (found.length === 1 ? found[0] : exact[0]).id;
  }
  const [{ data: acctData }, campuses] = await Promise.all([
    db.from("account").select("id, code, name, account_type").eq("org_id", org.id).eq("is_group", false).eq("active", true).in("account_type", ["bank", "cash"]).order("code"),
    campusCatalog(org.id),
  ]);
  const accts = acctData ?? [];
  // education loans: colleges and universities (and Finance-only books)
  const modes = loanAllowed(campuses) ? MODES : MODES.filter(([v]) => v !== "loan");

  let payer: { id: number; name: string; admission_no: string; class_key: string | null } | null = null;
  let open: { id: number; due_date: string; balance: number; demand: { label: string }; head: { name: string } }[] = [];
  let adv = 0;
  if (payerId) {
    const [p, lines, recs] = await Promise.all([
      l.from("payer").select("id, name, admission_no, class_key").eq("org_id", org.id).eq("id", payerId).maybeSingle(),
      l.from("fee_demand_line").select("id, due_date, balance, demand:fee_demand!fee_demand_line_org_id_demand_id_fkey(label, status), head:fee_head!fee_demand_line_org_id_head_id_fkey(name)").eq("payer_id", payerId).gt("balance", 0).order("due_date").limit(200),
      l.from("fee_receipt").select("advance").eq("payer_id", payerId).eq("status", "posted").gt("advance", 0),
    ]);
    payer = p.data;
    open = ((lines.data ?? []) as unknown as (typeof open[number] & { demand: { status: string } })[]).filter((x) => x.demand.status === "open");
    adv = ((recs.data ?? []) as { advance: number }[]).reduce((s, r) => s + Number(r.advance), 0);
  }
  const due = open.reduce((s, x) => s + Number(x.balance), 0);
  const today = todayIST();

  return (
    <div>
      <PageHeader title="Collect fees" />
      {!payer && (
        <Section>
          <form className="flex flex-wrap items-center gap-2">
            <label htmlFor="cq" className="sr-only">Search</label>
            <input id="cq" name="q" defaultValue={q} autoFocus placeholder="Name or admission number" className={`${inputBase} w-72`} />
            <button className={btnGhost}>Find</button>
          </form>
          {q && (found.length ? (
            <Table head={[{ label: "Admission no" }, { label: "Name" }, { label: "Class" }]}>
              {found.map((f) => <tr key={f.id}><td className={td}>{f.admission_no}</td><td className={td}><Link href={`/fees/collect?payer=${f.id}`} className={linkCls}>{f.name}</Link></td><td className={td}>{f.class_key}</td></tr>)}
            </Table>
          ) : <Empty>No student matches. Check the name or the admission number.</Empty>)}
        </Section>
      )}
      {payer && (
        <ActionForm action={collect} className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
          <input type="hidden" name="payer_id" value={payer.id} />
          <Section title={`${payer.name}, ${payer.admission_no}`} desc={payer.class_key ? `Class ${payer.class_key}` : undefined}
            right={<Link href="/fees/collect" className={linkCls}>Change student</Link>} flush>
            {open.length ? (
              <Table head={[{ label: "" }, { label: "Bill" }, { label: "Head" }, { label: "Due" }, { label: "Balance", right: true }]}>
                {open.map((x) => (
                  <tr key={x.id}><td className={td}><input type="checkbox" name="line" value={x.id} aria-label={`Pay ${x.head.name}`} /></td>
                    <td className={td}>{x.demand.label}</td><td className={td}>{x.head.name}</td><td className={td}>{fmtDate(x.due_date)}</td><td className={`${td} text-right tabular-nums`}>{amt(x.balance)}</td></tr>
                ))}
                <tr><td className={td} colSpan={4}><b>Total due</b></td><td className={`${td} text-right tabular-nums`}><b>{amt(due)}</b></td></tr>
              </Table>
            ) : <Empty>Nothing is due. Money taken now is kept as an advance.</Empty>}
            {adv > 0 && <p className="border-t border-cx-line px-5 py-3 text-[13px] text-cx-muted">Advance held: {inr(adv)}. Use it on the student page.</p>}
            <p className="border-t border-cx-line px-5 py-3 text-[12.5px] text-cx-faint">The oldest dues are paid first. To pay only some, tick them.</p>
          </Section>
          <Section title="Receipt">
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls} htmlFor="c-amt">Amount</label><input id="c-amt" name="amount" inputMode="decimal" defaultValue={due > 0 ? due.toFixed(2) : ""} className={inputCls} required /></div>
                <div><label className={labelCls} htmlFor="c-date">Date</label><input id="c-date" type="date" name="date" defaultValue={today} max={today} className={inputCls} /></div>
              </div>
              <div><label className={labelCls} htmlFor="c-mode">Mode</label><select required id="c-mode" name="mode" className={inputCls}>{modes.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
              <RequireWhen field="mode" values={["upi", "neft", "card", "gateway"]}><label className={labelCls} htmlFor="c-ref">Reference (UPI, bank, card)</label><input id="c-ref" name="reference" data-req className={inputCls} /></RequireWhen>
              <ShowWhen field="mode" values={["loan"]}>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelCls} htmlFor="c-lender">Lender</label><input id="c-lender" name="lender" data-req className={inputCls} placeholder="Bank or fee-finance company" /></div>
                  <div><label className={labelCls} htmlFor="c-loan">Loan number</label><input id="c-loan" name="loan_no" data-req className={inputCls} /></div>
                </div>
              </ShowWhen>
              <ShowWhen field="mode" values={["cheque", "dd"]}>
                <div className="grid grid-cols-3 gap-3">
                  <div><label className={labelCls} htmlFor="c-chq">Cheque or draft no</label><input id="c-chq" name="cheque_no" data-req className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="c-bank">Bank</label><input id="c-bank" name="cheque_bank" className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="c-cd">Cheque date</label><input id="c-cd" type="date" name="cheque_date" className={inputCls} /></div>
                </div>
              </ShowWhen>
              {books && <div><label className={labelCls} htmlFor="c-acc">Into account</label>
                <select id="c-acc" name="account_id" className={inputCls}><option value="">Usual account for this mode</option>{accts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>}
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls} htmlFor="c-ctr">Counter</label><input id="c-ctr" name="counter" className={inputCls} placeholder="Counter 1" /></div>
                <div><label className={labelCls} htmlFor="c-nar">Note</label><input id="c-nar" name="narration" className={inputCls} /></div>
              </div>
              <Remember scope="collect" fields={["mode", "account_id", "counter"]} />
              <div><Submit className={btnPrimary} pending="Saving">Save and print receipt</Submit></div>
            </div>
          </Section>
        </ActionForm>
      )}
    </div>
  );
}
