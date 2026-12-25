import Link from "next/link";
import { redirect } from "next/navigation";
import { isCashierOnly } from "@/lib/roles";
import { loose } from "@/lib/loose";
import { getCtx } from "@/lib/context";
import { NameBankPrompt } from "@/components/bank-account-form";
import { ReviewNotice } from "@/components/review-notice";
import { GENERIC_BANK } from "@/lib/bank/names";
import { balances, openDocs } from "@/lib/data";
import { todayIST, fyOf, inr, amt, fmtDate, KIND_LABEL, KIND_PATH } from "@/lib/format";
import { PageHeader, Section, Table, td, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { PairBars, Area, Spark, Ring, Radar, GREEN, GREY } from "@/components/charts";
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
        <Section><p className="text-[14px] leading-6 text-cx-text-2">There is nothing for your role here yet. Ask your finance head for access.</p></Section>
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
              ? "Set up the books once: choose your state and GST number, and a ready chart of accounts for Indian institutions and businesses is created. You can change and add accounts afterwards."
              : "The books for this organisation have not been set up yet. Ask your finance admin to set them up."}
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
  const spokes = held.slice(0, 8).map((r) => ({ label: r.name, v: r.closing }));
  if (!held.some((r) => r.account_type === "receivable") && owedToUs > 0 && spokes.length < 8) spokes.push({ label: "Owed to you", v: owedToUs });
  // the spider always draws (owner, 25 Dec 2026): with fewer than three places holding money, the other usual places join at ₹0
  for (const pad of [
    ...tb.filter((r) => (r.account_type === "bank" || r.account_type === "cash") && r.closing <= 0).map((r) => r.name),
    "Owed to you", "Deposits and advances", "Cash in hand",
  ]) {
    if (spokes.length >= 3) break;
    if (!spokes.some((x) => x.label === pad)) spokes.push({ label: pad, v: 0 });
  }

  const Card = ({ title, href, className = "", children }: { title?: string; href?: string; className?: string; children: React.ReactNode }) => (
    <section className={`rounded-[14px] bg-[#f4f5f7] p-5 ${className}`}>
      {/* only the title on its row (owner, 25 Dec 2026); where it leads, the title is the link */}
      {title && <h2 className="mb-4 text-[15px] font-semibold">{href ? <Link href={href} className="hover:underline">{title}</Link> : title}</h2>}
      {children}
    </section>
  );
  const Fig = ({ label, value, foot, spark, href }: { label: string; value: string; foot?: React.ReactNode; spark?: number[]; href?: string }) => {
    const body = (
      <section className="h-full rounded-[14px] bg-[#f4f5f7] p-5 transition-colors hover:bg-[#eceef1]">
        <p className="text-[13px] text-cx-muted">{label}</p>
        <p className="mt-2 text-[26px] font-semibold leading-8 tracking-[-0.02em] tabular-nums">{value}</p>
        {foot && <p className="mt-1.5 text-[12.5px]">{foot}</p>}
        {/* the small graph under the figure, across the card (owner, 25 Dec 2026) */}
        {spark && <div className="mt-3"><Spark values={spark} /></div>}
      </section>
    );
    return href ? <Link href={href} className="block">{body}</Link> : body;
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <h1 className="sr-only">Overview</h1>
        <div className="ml-auto flex flex-wrap gap-2">
          {canWrite && <Link href="/receipts/new" className={btnGhost}>Record a receipt</Link>}
          {canWrite && <Link href="/invoices/new" className={btnPrimary}>New invoice</Link>}
        </div>
      </div>

      <ReviewNotice db={db} org={org.id} />

      {canWrite && ctx.hasAny(["owner", "finance_head", "accountant"]) && generic && <NameBankPrompt account={generic.account_id} />}

      {waitingCount > 0 && (
        <p role="status" className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text">
          <Status tone="warn">{waitingCount} request{waitingCount === 1 ? " is" : "s are"} waiting for approval</Status>
          <Link href="/approvals" className={linkCls}>Open Approvals</Link>
        </p>
      )}
      {syncErr?.length ? (
        <p role="alert" className="mb-3 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text">
          Some fee collections from CampusTwin could not be posted:{" "}
          {(syncErr as { paid_on: string; message: string }[]).map((e) => `${e.paid_on === "1900-01-01" ? "all days" : fmtDate(e.paid_on)} (${e.message})`).join("; ")}.
          Fix the cause (for example an inactive fee account). It tries again tonight.
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Fig label="Cash and bank" value={m.fig(cashTotal)} spark={months.map((m) => m.a - m.b)} href="/bank" />
        <Fig label="Money in this month" value={m.fig(thisM.a)} spark={months.map((m) => m.a)} href="/receipts"
          foot={change != null && <span className={change >= 0 ? "font-medium text-[#0b8a3e]" : "font-medium text-cx-bad"}>{change >= 0 ? "▲" : "▼"} {Math.abs(change)}% <span className="font-normal text-cx-muted">vs last month</span></span>} />
        <Fig label="Money out this month" value={m.fig(thisM.b)} href="/payments" />
        <Fig label="Owed to you" value={m.fig(owedToUs)} href="/invoices?show=overdue"
          foot={overdue.length > 0 && <span className="font-medium text-cx-bad">{overdue.length} overdue</span>} />
      </div>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card title={`Money in and out, ${fy.label}`} href="/reports">
          {months.some((m) => m.a || m.b) ? <><PairBars rows={months} label={`Money in and out, ${fy.label}`} fmt={m.tiny} /><p className="mt-3 flex items-center gap-4 text-[12.5px] text-cx-muted"><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: GREEN }} />Money in</span><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: GREY }} />Money out</span></p></> : <p className="py-10 text-center text-[14px] text-cx-muted">No money in or out this year yet</p>}
        </Card>
        <Card title="Where the money is" href="/bank">
          <p className="mb-4 text-[26px] font-semibold tracking-[-0.02em] tabular-nums">{m.fig(cashTotal)}</p>
          {/* a spider graph (owner, 25 Dec 2026): one spoke per account the money sits in, so more accounts make more spokes */}
          {spokes.length >= 3
            ? <Radar label="Where the money is" fmt={m.tiny} axes={spokes} />
            : cash.length ? <ul className="space-y-3">{cash.map((r) => <li key={r.account_id} className="flex justify-between text-[14px]"><span>{r.name}</span><span className="font-medium tabular-nums">{m.fig(r.closing)}</span></li>)}</ul>
            : <p className="text-[14px] text-cx-muted">No bank or cash accounts</p>}
        </Card>
      </div>

      <div className="mt-4 grid items-stretch gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Card title="Money in, last 30 days" href="/receipts">
          <p className="-mt-1 mb-3 text-[26px] font-semibold tracking-[-0.02em] tabular-nums">{m.fig(in30)}</p>
          <Area points={last30} label={`Money in over the last 30 days: ${m.fig(in30)}`} />
          <div className="mt-2 flex justify-between text-[11.5px] text-cx-muted"><span>{last30[0].label}</span><span>Today</span></div>
        </Card>
        <Card title="Owed to you by age" href="/invoices?show=overdue">
          <ul className="space-y-3.5">
            {["Not due", "1–30 days late", "31–60 days late", "Over 60 days late"].map((l, i) => (
              <li key={l}>
                <div className="mb-1.5 flex justify-between text-[13px]"><span>{l}</span><span className="font-medium tabular-nums">{m.fig(ages[i])}</span></div>
                <div className="h-2 rounded-full bg-white"><div className="h-2 rounded-full" style={{ width: `${(ages[i] / ageMax) * 100}%`, background: i === 0 ? "linear-gradient(90deg, #3ee07f, #a8f0c6)" : i === 1 ? "linear-gradient(90deg, #f5b544, #f9d48f)" : "linear-gradient(90deg, #ef5b4c, #f59a90)" }} /></div>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Spent of what came in">
          <div className="flex items-center gap-5">
            <Ring pct={spent} color={spent > 100 ? "#ef5b4c" : GREEN}><span><b className="block text-[22px] font-semibold tabular-nums">{spent}%</b><span className="text-[11.5px] text-cx-muted">{fy.label}</span></span></Ring>
            <dl className="space-y-2.5 text-[13px]">
              <div><dt className="text-cx-muted">Income</dt><dd className="font-semibold tabular-nums">{m.fig(income)}</dd></div>
              <div><dt className="text-cx-muted">Spending</dt><dd className="font-semibold tabular-nums">{m.fig(expense)}</dd></div>
              <div><dt className="text-cx-muted">{income - expense >= 0 ? "Surplus" : "Deficit"}</dt><dd className={`font-semibold tabular-nums ${income - expense >= 0 ? "text-[#0b8a3e]" : "text-cx-bad"}`}>{m.fig(Math.abs(income - expense))}</dd></div>
            </dl>
          </div>
        </Card>
      </div>

      <div className="mt-4">
        <section className="min-w-0">
          <h2 className="mb-3 text-[15px] font-semibold"><Link href="/reports" className="hover:underline">Recent entries</Link></h2>
          {recent.data?.length ? (
            <Table head={[{ label: "Number" }, { label: "Type" }, { label: "With" }, { label: "Date" }, { label: "Amount", right: true }]}>
              {recent.data.map((v) => (
                <tr key={v.id}>
                  <td className={td}><Link href={`/v/${v.id}`} className={linkCls}>{v.number}</Link>{v.status === "cancelled" && <span className="ml-2 text-[12px] text-cx-muted">cancelled</span>}</td>
                  <td className={td}>{KIND_LABEL[v.kind]}</td>
                  <td className={td}>{(v.party as unknown as { name: string } | null)?.name ?? ""}</td>
                  <td className={td}>{fmtDate(v.date)}</td>
                  <td className={`${td} text-right tabular-nums`}>{m.fig(Number(v.total ?? v.amount ?? 0))}</td>
                </tr>
              ))}
            </Table>
          ) : <p className="text-[14px] text-cx-muted">Nothing posted yet</p>}
          {draftCount > 0 && <p className="mt-3 text-[13px]"><Link href={`${draftPath}?status=draft`} className={linkCls}>{draftCount} draft{draftCount === 1 ? "" : "s"} not posted yet</Link></p>}
        </section>
      </div>
    </div>
  );
}
