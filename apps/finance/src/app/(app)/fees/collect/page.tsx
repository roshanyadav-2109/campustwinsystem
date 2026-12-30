import { Face } from "@/components/who";
import Link from "next/link";
import { feeCtx, MODES, campusCatalog, loanAllowed } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { fmtDate, rs, todayIST } from "@/lib/format";
import { PageHeader, Section, Kpi, Chip, Empty, inputCls, labelCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { Pic } from "@/components/pic";
import { Picks } from "@/components/picks";
import { Letter } from "@/components/people";
import { Icon } from "@/components/icons";
import { MODE_PIC, MODE_SHORT } from "@/lib/mode-pic";
import { ActionForm, Submit } from "@/components/action-form";
import { collect } from "../actions";
import { Remember, RequireWhen, ShowWhen } from "@/components/remember";

export const metadata = { title: "Collect fees" };

/** "Class 10" for a school class; a batch such as "BCOM Year 1" is said as it is. */
const classSay = (k: string | null | undefined) => (k ? (/year|sem|batch/i.test(k) ? k : `Class ${k}`) : "");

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

  const late = open.filter((x) => x.due_date < today).reduce((s, x) => s + Number(x.balance), 0);

  if (!payer) return (
    <div>
      <PageHeader title="Collect fees" />
      <Section>
        <div className="flex flex-col items-center px-2 pb-6 pt-8 text-center">
          <Pic name="student" size={104} />
          <h2 className="mt-3 text-[20px] font-semibold tracking-[-0.01em]">Who is paying?</h2>
          <form className="relative mt-5 w-full max-w-[560px]">
            <label htmlFor="cq" className="sr-only">Name or admission number</label>
            <Icon name="search" size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-cx-muted" />
            <input id="cq" name="q" defaultValue={q} autoFocus placeholder="Name or admission number" className="filter-grey h-14 w-full rounded-xl pl-12 pr-28 text-[16px] outline-none focus:border-cx-main focus:bg-white" />
            <button className={`${btnPrimary} absolute right-2 top-2 !h-10 px-5`}>Find</button>
          </form>
        </div>
        {q && (found.length ? (
          <ul className="grid gap-3 border-t border-cx-line pt-5 sm:grid-cols-2 xl:grid-cols-3">
            {found.map((f) => (
              <li key={f.id} className="min-w-0"><Link href={`/fees/collect?payer=${f.id}`} className="edge group flex items-center gap-3 rounded-xl p-3 hover:border-cx-main hover:bg-cx-hover"><Face id={f.id} size={44} />
                <span className="min-w-0 flex-1"><span className="block text-[14.5px] font-medium leading-5">{f.name}</span><span className="block truncate text-[13px] text-cx-text-2">{classSay(f.class_key)}</span></span><span className="shrink-0 text-right text-[12.5px]"><span className="block text-cx-text-2">Admission no</span><span className="block tabular-nums">{f.admission_no}</span></span><Icon name="chevron-right" size={16} className="text-cx-muted" /></Link></li>
            ))}
          </ul>
        ) : <Empty>No student matches. Check the name or the admission number.</Empty>)}
      </Section>
    </div>
  );

  return (
    <div>
      <PageHeader title="Collect fees" back={{ href: "/fees/collect", label: "Another student" }} />
      <ActionForm action={collect} className="grid items-start gap-3 xl:grid-cols-2">
        <input type="hidden" name="payer_id" value={payer.id} />
        <div className="grid gap-3">
          <Section>
            <div className="flex flex-wrap items-center gap-4">
              <Face id={payer.id} size={60} />
              <div className="min-w-0 flex-1"><p className="truncate text-[18px] font-semibold tracking-[-0.01em]">{payer.name}</p><p className="text-[13.5px] text-cx-text-2">{classSay(payer.class_key)}</p></div>
              <p className="text-[13.5px]"><span className="block text-cx-text-2">Admission no</span><span className="block tabular-nums">{payer.admission_no}</span></p>
              <Link href="/fees/collect" className={`${btnGhost} max-sm:w-full`}>Change student</Link>
            </div>
          </Section>
          <div className="grid grid-cols-2 gap-3 max-sm:gap-2">
            <Kpi label="To pay" value={due ? rs(due) : "N/A"} pic={due ? "receipt" : "approve"} sub={late > 0 ? <span className="font-medium text-cx-bad">{rs(late)} late</span> : due ? "Nothing late" : "All paid"} />
            <Kpi label="Paid in advance" value={adv ? rs(adv) : "N/A"} pic="wallet" sub={adv > 0 ? <Link href={`/fees/payers/${payer.id}`} className={linkCls}>Use it</Link> : undefined} />
          </div>
          <Section title="What is due" right={open.length > 1 && <span className="text-[13px] text-cx-text-2">Oldest is paid first. Tick to pay only some.</span>}>
            {open.length ? (
              <ul className="space-y-2">
                {open.map((x) => {
                  const old = x.due_date < today;
                  return (
                    <li key={x.id}><label className="edge flex cursor-pointer items-center gap-3.5 rounded-lg px-3.5 py-2.5 hover:bg-cx-hover has-[:checked]:border-cx-main has-[:checked]:bg-cx-sel">
                      <input type="checkbox" name="line" value={x.id} aria-label={`Pay ${x.head.name}`} className="h-[18px] w-[18px]" />
                      <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{x.head.name}</span><span className="block truncate text-[13px] text-cx-text-2">{x.demand.label}<span className={`sm:hidden ${old ? "text-cx-bad" : ""}`}>, {old ? "late since" : "by"} {fmtDate(x.due_date)}</span></span></span>
                      <span className="max-sm:hidden"><Chip tone={old ? "bad" : "off"}>{old ? "Late, " : "By "}{fmtDate(x.due_date)}</Chip></span>
                      <b className="text-right sm:w-[92px] text-[14.5px] font-semibold tabular-nums">{rs(x.balance)}</b>
                    </label></li>
                  );
                })}
              </ul>
            ) : <Empty pic="approve">Nothing is due. Money taken now is kept as an advance.</Empty>}
          </Section>
        </div>
        <Section title="Take the money">
          <div className="grid gap-4">
            <div>
              <label className={labelCls} htmlFor="c-amt">Amount</label>
              <div className="relative"><span aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-[24px] font-bold text-cx-main">₹</span>
                <input id="c-amt" name="amount" inputMode="decimal" defaultValue={due > 0 ? due.toFixed(2) : ""} className="filter-grey h-16 w-full rounded-xl pl-11 pr-4 text-[26px] font-bold tabular-nums tracking-[-0.02em] outline-none focus:border-cx-main focus:bg-white" required /></div>
            </div>
            <Picks name="mode" label="Paid by" value={modes[0][0]} options={modes.map(([v, t]) => ({ value: v, text: MODE_SHORT[v] ?? t, pic: MODE_PIC[v] ?? "money" }))} />
            <RequireWhen field="mode" values={["upi", "neft", "card", "gateway"]}><label className={labelCls} htmlFor="c-ref">Reference number</label><input id="c-ref" name="reference" data-req className={inputCls} placeholder="From the UPI, bank or card slip" /></RequireWhen>
            <ShowWhen field="mode" values={["loan"]}>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls} htmlFor="c-lender">Lender</label><input id="c-lender" name="lender" data-req className={inputCls} placeholder="Bank or loan company" /></div>
                <div><label className={labelCls} htmlFor="c-loan">Loan number</label><input id="c-loan" name="loan_no" data-req className={inputCls} /></div>
              </div>
            </ShowWhen>
            <ShowWhen field="mode" values={["cheque", "dd"]}>
              <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
                <div><label className={labelCls} htmlFor="c-chq">Cheque or draft number</label><input id="c-chq" name="cheque_no" data-req className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="c-bank">Bank</label><input id="c-bank" name="cheque_bank" className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="c-cd">Cheque date</label><input id="c-cd" type="date" name="cheque_date" className={inputCls} /></div>
              </div>
            </ShowWhen>
            <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <div><label className={labelCls} htmlFor="c-date">Date</label><input id="c-date" type="date" name="date" defaultValue={today} max={today} className={inputCls} /></div>
              {books && <div><label className={labelCls} htmlFor="c-acc">Money goes to</label>
                <select id="c-acc" name="account_id" className={inputCls}><option value="">Usual account</option>{accts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>}
              <div><label className={labelCls} htmlFor="c-ctr">Counter</label><input id="c-ctr" name="counter" className={inputCls} placeholder="Counter 1" /></div>
              <div><label className={labelCls} htmlFor="c-nar">Note</label><input id="c-nar" name="narration" className={inputCls} /></div>
            </div>
            <Remember scope="collect" fields={["mode", "account_id", "counter"]} />
            <Submit className={`${btnPrimary} !h-12 w-full text-[15px]`} pending="Saving">Save and print receipt</Submit>
          </div>
        </Section>
      </ActionForm>
    </div>
  );
}
