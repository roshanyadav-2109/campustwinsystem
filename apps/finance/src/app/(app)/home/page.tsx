import Link from "next/link";
import { redirect } from "next/navigation";
import { isCashierOnly } from "@/lib/roles";
import { loose } from "@/lib/loose";
import { getCtx } from "@/lib/context";
import { BankAccountForm } from "@/components/bank-account-form";
import { Panel } from "@/components/panel";
import { Pic, Jobs, type Job } from "@/components/pic";
import { Person } from "@/components/people";
import { Icon } from "@/components/icons";
import { Key, OUT, Split } from "@/components/split";
import type { PicName } from "@/lib/pictures";
import { onPhone } from "@/phone/on-phone";
import { PhoneHome } from "@/phone/home";
import { ReviewNotice } from "@/components/review-notice";
import { GENERIC_BANK } from "@/lib/bank/names";
import { balances, openDocs } from "@/lib/data";
import { todayIST, fyOf, fmtDate, KIND_LABEL, KIND_PATH } from "@/lib/format";
import { PageHeader, Section, Table, Kpi, Empty, td, tdHide, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { PairBars, Area, Spark, Ring, Radar, GREEN } from "@/components/charts";
import { cookies } from "next/headers";
import { VIEW_COOKIE, readView, makeMoney } from "@/lib/money-view";
import type { Rate } from "@/components/view-panel";

export const metadata = { title: "Home" };

export default async function Home() {
  const ctx = await getCtx();
  const { db, org, setUp, isAdmin, canWrite } = ctx;
  // a cashier's home is the fee counter: the books (and so the cash totals) are not theirs to read
  if (setUp && isCashierOnly(ctx)) redirect("/fees");
  // no books (Finance Basic, or books not started): the fee screens are the home
  if (!ctx.books) {
    if (!ctx.feesReady) redirect("/upgrade");
    const { data: caps } = await loose(db).rpc("fee_caps", { p_org: org.id });
    if ((caps as { read?: boolean } | null)?.read) redirect("/fees");
    return (
      <div>
        <PageHeader title="Home" sub={org.name} />
        <Section><p className="text-[14px] leading-6 text-cx-text-2">Your role has no pages here yet. Ask your finance head for access.</p></Section>
      </div>
    );
  }
  if (!setUp) {
    return (
      <div>
        <PageHeader title="Welcome to Eternity Finance" sub={org.name} />
        <Section>
          <p className="text-[14px] leading-6 text-cx-text-2">
            {isAdmin
              ? "Choose your state and GST number. A ready chart of accounts is made, and you can change it later."
              : "The books are not set up yet. Ask your finance head to set them up."}
          </p>
          {isAdmin && <Link href="/setup" className={`${btnPrimary} mt-4`}>Set up the books</Link>}
        </Section>
      </div>
    );
  }

  const today = todayIST();
  const fy = fyOf(today);
  const decides = ctx.isApprover || ctx.isHead || ctx.isOwner;
  const since = (() => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 29); const m = d.toISOString().slice(0, 10); return m < fy.start ? m : fy.start; })();
  const [tb, receivable, payable, recent, drafts, syncQ, waitingQ, flowQ, rateQ, jar] = await Promise.all([
    balances(db, org.id, fy.start, today),
    openDocs(db, org.id, "sales_invoice"),
    openDocs(db, org.id, "purchase_bill"),
    db.from("voucher").select("id, kind, number, date, total, amount, status, party:party!voucher_org_id_party_id_fkey(name)").eq("org_id", org.id).neq("status", "draft").order("date", { ascending: false }).order("posted_at", { ascending: false, nullsFirst: false }).limit(8),
    db.from("voucher").select("kind").eq("org_id", org.id).eq("status", "draft").limit(500),
    // H4: fee entries from CampusTwin that could not be posted overnight (the nightly job carries on with the others)
    ctx.hasAny(["owner", "finance_head"])
      ? loose(db).from("fee_sync_error").select("paid_on, message, tries").eq("org_id", org.id).is("resolved_at", null).order("last_at", { ascending: false }).limit(5)
      : Promise.resolve({ data: null }),
    // requests waiting for a second person that this person could decide (the list itself sorts out the checker role)
    decides
      ? loose(db).from("approval").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("status", "pending").neq("maker_id", ctx.userId)
      : Promise.resolve({ count: 0 }),
    // money in and out by day, for the graphs (posted receipts and payments only)
    db.from("voucher").select("kind, date, amount, total").eq("org_id", org.id).eq("status", "posted").in("kind", ["receipt", "payment"]).gte("date", since).lte("date", today).limit(20000),
    // the institution's exchange rates, newest first (rupees for one unit), for "Show amounts in"
    loose(db).from("fx_rate").select("currency, on_date, rate").eq("org_id", org.id).order("on_date", { ascending: false }).limit(300),
    cookies(),
  ]);
  const rates: Rate[] = [];
  for (const r of ((rateQ as { data: { currency: string; on_date: string; rate: number }[] | null }).data ?? [])) if (!rates.some((x) => x.currency === r.currency)) rates.push({ currency: r.currency, rate: Number(r.rate), on: fmtDate(r.on_date) });
  const want = readView(jar.get(VIEW_COOKIE)?.value);
  const view = want.cur === "INR" || rates.some((r) => r.currency === want.cur) ? want : { ...want, cur: "INR" };
  const m = makeMoney(view, rates.find((r) => r.currency === view.cur)?.rate ?? 1);
  const syncErr = syncQ.data as unknown[] | null;
  const waitingCount = (waitingQ as { count: number | null }).count ?? 0;
  const cash = tb.filter((r) => r.account_type === "bank" || r.account_type === "cash");
  const cashTotal = cash.reduce((s, r) => s + r.closing, 0);
  const generic = cash.find((r) => r.account_type === "bank" && r.name === GENERIC_BANK);
  const income = -tb.filter((r) => r.root_type === "income").reduce((s, r) => s + r.closing, 0);
  const expense = tb.filter((r) => r.root_type === "expense").reduce((s, r) => s + r.closing, 0);
  const owedToUs = receivable.reduce((s, d) => s + d.due, 0);
  const weOwe = payable.reduce((s, d) => s + d.due, 0);
  const overdue = receivable.filter((d) => d.due_date && d.due_date < today);
  // Drafts link to the list holding most of them.
  const draftKinds = new Map<string, number>();
  for (const d of drafts.data ?? []) draftKinds.set(d.kind, (draftKinds.get(d.kind) ?? 0) + 1);
  const draftCount = drafts.data?.length ?? 0;
  const draftPath = KIND_PATH[[...draftKinds.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "journal"];

  // ---- the graphs' figures
  const flows = (flowQ.data ?? []) as { kind: string; date: string; amount: number | null; total: number | null }[];
  const months: { key: string; label: string; a: number; b: number }[] = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(Date.UTC(Number(fy.start.slice(0, 4)), 3 + i, 1));
    const key = d.toISOString().slice(0, 7);
    if (key > today.slice(0, 7)) break;
    months.push({ key, label: d.toLocaleString("en-IN", { month: "short", timeZone: "UTC" }), a: 0, b: 0 });
  }
  const byMonth = new Map(months.map((m) => [m.key, m]));
  const days = new Map<string, number>();
  const from30 = (() => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 29); return d.toISOString().slice(0, 10); })();
  for (const f of flows) {
    const v = Number(f.amount ?? f.total ?? 0);
    const m = byMonth.get(f.date.slice(0, 7));
    if (m && f.date >= fy.start) { if (f.kind === "receipt") m.a += v; else m.b += v; }
    if (f.kind === "receipt" && f.date >= from30) days.set(f.date, (days.get(f.date) ?? 0) + v);
  }
  const last30 = Array.from({ length: 30 }, (_, i) => { const d = new Date(`${from30}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + i); const k = d.toISOString().slice(0, 10); return { label: fmtDate(k), v: days.get(k) ?? 0 }; });
  const in30 = last30.reduce((s, p) => s + p.v, 0);
  const thisM = months[months.length - 1] ?? { a: 0, b: 0 };
  const lastM = months[months.length - 2];
  const change = lastM && lastM.a > 0 ? Math.round(((thisM.a - lastM.a) / lastM.a) * 100) : null;
  const ageOf = (d: string | null) => { if (!d || d >= today) return 0; const n = (Date.parse(today) - Date.parse(d)) / 864e5; return n <= 30 ? 1 : n <= 60 ? 2 : 3; };
  const ages = [0, 0, 0, 0];
  for (const d of receivable) ages[ageOf(d.due_date)] += d.due;
  const ageMax = Math.max(1, ...ages);
  const spent = income > 0 ? Math.round((expense / income) * 100) : 0;
  // the spokes: accounts holding money (banks, cash, money owed, deposits, advances, tax to get back), largest first, at most 8;
  // buildings and other fixed assets are not money and stay out
  const held = tb.filter((r) => r.root_type === "asset" && r.account_type !== "fixed_asset" && r.closing > 0).sort((x, y) => y.closing - x.closing);
  const spokes = held.slice(0, 8).map((r) => ({ label: r.name === "Accounts receivable" ? "Owed to you" : r.name, v: r.closing }));
  if (!held.some((r) => r.account_type === "receivable") && owedToUs > 0 && spokes.length < 8) spokes.push({ label: "Owed to you", v: owedToUs });
  // the spider always draws (owner, 25 Dec 2026): with fewer than three places holding money, the other usual places join at ₹0
  for (const pad of [
    ...tb.filter((r) => (r.account_type === "bank" || r.account_type === "cash") && r.closing <= 0).map((r) => r.name),
    "Owed to you", "Deposits and advances", "Cash in hand",
  ]) {
    if (spokes.length >= 3) break;
    if (!spokes.some((x) => x.label === pad)) spokes.push({ label: pad, v: 0 });
  }

  // what waits for this person, as pictures with a number
  const syncList = (syncErr ?? []) as { paid_on: string; message: string }[];
  const canFees = ctx.feesReady, counter = canFees && ctx.hasAny(["owner", "finance_head", "accountant", "cashier"]);
  const jobs: Job[] = [
    ...(counter ? [{ href: "/fees/collect", label: "Collect fees" }] : []),
    ...(canWrite ? [{ href: "/receipts/new", label: "Money in", pic: "in" as const }, { href: "/payments/new", label: "Money out", pic: "out" as const }, { href: "/invoices/new", label: "New invoice", pic: "receipt" as const }, { href: "/bills/new", label: "Add a bill", pic: "calculator" as const }] : []),
    ...(decides || canWrite ? [{ href: "/approvals", label: "Approve", count: waitingCount }] : []),
    ...(canFees ? [{ href: "/fees/reminders", label: "Send reminders" }] : []),
    ...(canWrite ? [{ href: "/bank/match", label: "Match with bank", pic: "bank" as const }] : []),
    { href: "/reports", label: "See reports" },
  ];
  const inBank = cash.filter((r) => r.account_type === "bank").reduce((s, r) => s + Math.max(0, r.closing), 0), inHand = cash.filter((r) => r.account_type === "cash").reduce((s, r) => s + Math.max(0, r.closing), 0);
  const late = overdue.reduce((s, d) => s + d.due, 0);
  const AGE = [["Not due yet", "#16b364"], ["Up to 30 days late", "#f5b52e"], ["31 to 60 days late", "#fb8a3c"], ["Over 60 days late", "#ef4a5f"]] as const;
  const arrow = (k: string): PicName => (k === "receipt" ? "in" : k === "payment" ? "out" : k === "journal" || k === "contra" ? "books" : "receipt");
  const parts = {
    jobs, m, months, last30, in30, ages, ageMax, spokes, cash, cashTotal, inBank, inHand, late, owedToUs, weOwe, overdue: overdue.length, change, thisM, spent, income, expense, fy: fy.label,
  };
  const entries = (recent.data ?? []).map((v) => ({ id: v.id, number: v.number, kind: v.kind, label: KIND_LABEL[v.kind], pic: arrow(v.kind), cancelled: v.status === "cancelled", who: (v.party as unknown as { name: string } | null)?.name ?? "", date: fmtDate(v.date), amount: m.fig(Number(v.total ?? v.amount ?? 0)) }));
  const drafted = draftCount > 0 ? { href: `${draftPath}?status=draft`, n: draftCount } : null;
  const notices = (
    <>
      <ReviewNotice db={db} org={org.id} />
      {syncList.length > 0 && (
        <p role="alert" className="edge mb-3 flex items-center gap-3 rounded-xl bg-white px-4 py-3 text-[13.5px]">
          <Pic name="bell" size={34} />
          <span>Some fee collections from CampusTwin could not be recorded: {syncList.map((e) => `${e.paid_on === "1900-01-01" ? "all days" : fmtDate(e.paid_on)} (${e.message})`).join("; ")}. Fix the reason shown. It is tried again tonight.</span>
        </p>
      )}
    </>
  );
  const nameBank = canWrite && ctx.hasAny(["owner", "finance_head", "accountant"]) && generic ? <Panel button="Name your bank account" title="Name your bank account"><BankAccountForm id="name-bank" account={generic.account_id} submit="Save" /></Panel> : null;

  if (await onPhone()) return <PhoneHome {...parts} notices={notices} entries={entries} drafted={drafted} nameBank={nameBank} />;

  return (
    <div>
      <PageHeader title="Home" sub={fy.label}>{nameBank}</PageHeader>
      {notices}
      <Jobs items={jobs} />
      <div className="mb-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Cash and bank" value={m.fig(cashTotal)} pic="wallet" href="/bank"><Split a={inBank} b={inHand} an="Bank" bn="Cash" fmt={m.tiny} /></Kpi>
        <Kpi label="Money in this month" value={thisM.a ? m.fig(thisM.a) : "N/A"} pic="in" href="/receipts"
          sub={change != null && <span className={`inline-flex items-center gap-1 font-medium ${change >= 0 ? "text-[#0b8a3e]" : "text-cx-bad"}`}><Icon name={change >= 0 ? "arrow-up" : "arrow-down"} size={14} />{Math.abs(change)}% <span className="font-normal text-cx-text-2">against last month</span></span>}>
          <Spark values={months.map((x) => x.a)} />
        </Kpi>
        <Kpi label="Money out this month" value={thisM.b ? m.fig(thisM.b) : "N/A"} pic="out" href="/payments">{thisM.b ? <Spark values={months.map((x) => x.b)} color="#ef4a5f" /> : null}</Kpi>
        <Kpi label="Owed to you" value={owedToUs ? m.fig(owedToUs) : "N/A"} pic="clock" href="/invoices?show=overdue">
          {owedToUs > 0 && <Split a={owedToUs - late} b={late} an="On time" bn={`${overdue.length} late`} bad fmt={m.tiny} />}
        </Kpi>
      </div>

      <div className="mb-3 grid items-stretch gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Section title="Money in and out" right={<Link href="/reports" className={linkCls}>View all</Link>}>
          {months.some((x) => x.a || x.b)
            ? <><PairBars rows={months} label={`Money in and out, ${fy.label}`} fmt={m.tiny} height={250} /><p className="mt-2 flex items-center gap-5 text-[13px]"><Key ink={GREEN}>Money in</Key><Key ink={OUT}>Money out</Key></p></>
            : <Empty pic="money">No money has come in or gone out this year</Empty>}
        </Section>
        <Section title="Where the money is" right={<Link href="/bank" className={linkCls}>View all</Link>}>
          {spokes.length >= 3
            ? <Radar label="Where the money is" fmt={m.tiny} axes={spokes} />
            : cash.length ? <ul className="space-y-3">{cash.map((r) => <li key={r.account_id} className="flex justify-between text-[14px]"><span>{r.name}</span><span className="font-medium tabular-nums">{m.fig(r.closing)}</span></li>)}</ul>
            : <Empty pic="bank">No bank or cash account yet</Empty>}
        </Section>
      </div>

      <div className="mb-3 grid items-stretch gap-3 lg:grid-cols-2 xl:grid-cols-3">
        <Section title="Last 30 days">
          <b className="mb-2 block text-[23px] font-bold leading-8 tracking-[-0.02em] tabular-nums">{in30 ? m.fig(in30) : "N/A"}</b>
          <Area points={last30} label={`Money in over the last 30 days: ${m.fig(in30)}`} height={170} />
          <div className="mt-2 flex justify-between text-[12.5px] text-cx-text-2"><span>{last30[0].label}</span><span>Today</span></div>
        </Section>
        <Section title="How late is it" right={<Link href="/invoices?show=overdue" className={linkCls}>See who</Link>}>
          <ul className="sec-fill gap-3.5">
            {AGE.map(([l, ink], i) => (
              <li key={l}>
                <div className="mb-1.5 flex justify-between text-[13.5px]"><span>{l}</span><span className="font-semibold tabular-nums">{ages[i] ? m.fig(ages[i]) : "N/A"}</span></div>
                <div className="h-2.5 overflow-hidden rounded-full bg-[#eef1f0]"><div className="h-full rounded-full" style={{ width: `${(ages[i] / ageMax) * 100}%`, background: ink }} /></div>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Income and spending" className="lg:max-xl:col-span-2">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <Ring pct={spent} size={132} color={spent > 100 ? "#ef4a5f" : GREEN}><span><b className="block text-[23px] font-bold tabular-nums">{spent}%</b><span className="text-[12.5px] text-cx-text-2">spent</span></span></Ring>
            <dl className="min-w-[150px] flex-1 space-y-3 text-[13.5px]">
              {([["Income", income, "in"], ["Spending", expense, "out"], [income - expense >= 0 ? "Left over" : "Short by", Math.abs(income - expense), "wallet"]] as const).map(([l, v, p]) => (
                <div key={l} className="flex items-center gap-3"><Pic name={p} size={32} /><div><dt className="text-cx-text-2">{l}</dt><dd className="text-[15px] font-semibold tabular-nums">{v ? m.fig(v) : "N/A"}</dd></div></div>
              ))}
            </dl>
          </div>
        </Section>
      </div>

      <Section title="Latest entries" flush right={<>{drafted && <Link href={drafted.href} className={btnGhost}>{drafted.n} draft{drafted.n === 1 ? "" : "s"} to post</Link>}<Link href="/reports" className={linkCls}>View all</Link></>}>
        {entries.length ? (
          <Table head={[{ label: "Entry" }, { label: "With" }, { label: "Date", hide: true }, { label: "Amount", right: true }]}>
            {entries.map((v) => (
              <tr key={v.id}>
                <td className={td}><Link href={`/v/${v.id}`} className="group/en flex items-center gap-3"><Pic name={v.pic} size={34} /><span><span className="block font-medium group-hover/en:text-cx-link">{v.label}</span><span className="block text-[12.5px] text-cx-muted">{v.number}{v.cancelled && ", cancelled"}</span></span></Link></td>
                <td className={td}>{v.who && <Person name={v.who} size={30} />}</td>
                <td className={tdHide}>{v.date}</td>
                <td className={`${td} text-right text-[14px] font-semibold tabular-nums ${v.cancelled ? "text-cx-muted line-through" : v.kind === "receipt" ? "text-[#0b8a3e]" : v.kind === "payment" ? "text-cx-bad" : ""}`}>{!v.cancelled && (v.kind === "receipt" ? "+" : v.kind === "payment" ? "-" : "")}{v.amount}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty pic="receipt">No entries yet</Empty>}
      </Section>
    </div>
  );
}
