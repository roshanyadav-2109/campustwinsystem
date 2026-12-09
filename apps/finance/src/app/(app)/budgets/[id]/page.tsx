import Link from "next/link";
import { notFound } from "next/navigation";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, amt } from "@/lib/format";
import { dimensions } from "@/lib/ledger";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setBudgetLine, removeBudgetLine, approveBudget, setBudgetStop } from "../actions";

export const metadata = { title: "Budget" };
type B = { id: number; fy: string; version: number; name: string; status: string; hard_stop: string };
type L = { account_id: number; cost_centre_id: number | null; fund_id: number | null; amount: string };
type Acc = { id: number; code: string; name: string; root_type: string };
type V = { code: string | null; name: string; root_type: string; budget: string; actual: string; variance: string; pct: string | null };

export default async function BudgetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ dim?: string; from?: string; to?: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const sp = await searchParams;
  const { db, org, canWrite, isHead, isOwner } = await requireBooks();
  const l = loose(db);
  const { data: b } = await l.from("budget").select("id, fy, version, name, status, hard_stop").eq("org_id", org.id).eq("id", Number(id)).maybeSingle();
  if (!b) notFound();
  const budget = b as B;
  const start = `${budget.fy.slice(0, 4)}-04-01`, end = `${Number(budget.fy.slice(0, 4)) + 1}-03-31`;
  const today = todayIST();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from! : start;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? sp.to! : today < end && today >= start ? today : end;
  const dim = sp.dim === "cost_centre" || sp.dim === "fund" ? sp.dim : "account";
  const [{ data: lines }, { data: accs }, dims, { data: rep }] = await Promise.all([
    l.from("budget_line").select("account_id, cost_centre_id, fund_id, amount").eq("budget_id", budget.id).limit(20000),
    l.from("account").select("id, code, name, root_type").eq("org_id", org.id).eq("active", true).eq("is_group", false).in("root_type", ["income", "expense", "asset"]).order("code").limit(1000),
    dimensions(db, org.id),
    l.rpc("rpt_budget_vs_actual", { p_org: org.id, p_budget: budget.id, p_from: from, p_to: to, p_dim: dim }),
  ]);
  const accounts = (accs ?? []) as Acc[];
  const an = new Map(accounts.map((a) => [a.id, a]));
  const cn = new Map(dims.costCentres.map((c) => [c.id, c.name])), fnm = new Map(dims.funds.map((c) => [c.id, c.name]));
  // one row per account / cost centre / fund, summed over the months
  const grouped = new Map<string, { account_id: number; cc: number | null; fund: number | null; total: number }>();
  for (const x of (lines ?? []) as L[]) {
    const k = `${x.account_id}|${x.cost_centre_id ?? ""}|${x.fund_id ?? ""}`;
    const g = grouped.get(k) ?? { account_id: x.account_id, cc: x.cost_centre_id, fund: x.fund_id, total: 0 };
    g.total += Number(x.amount); grouped.set(k, g);
  }
  const rows = [...grouped.values()].sort((a, b2) => (an.get(a.account_id)?.code ?? "").localeCompare(an.get(b2.account_id)?.code ?? ""));
  const report = (rep ?? []) as V[];
  const draft = budget.status === "draft";
  const q = (o: Record<string, string>) => `/budgets/${budget.id}?${new URLSearchParams({ dim, from, to, ...o })}`;

  return (
    <div className="space-y-4">
      <PageHeader title={budget.name} sub={`${budget.fy}, version ${budget.version}. ${draft ? "Draft: not yet in force." : budget.status === "approved" ? "In force." : "Replaced by a later version."}`}>
        {draft && (isHead || isOwner) && <ActionForm action={approveBudget}><input type="hidden" name="id" value={budget.id} /><Submit className={btnPrimary} pending="Approving">Approve this budget</Submit></ActionForm>}
        <Link href="/budgets" className={btnGhost}>All budgets</Link>
      </PageHeader>
      {budget.status !== "archived" && (
        <Section title="When an expense would pass this budget" desc="Checked when a purchase bill or journal is posted, for every account that has a line here (the cost centre's own lines when it has some): what has been spent this year plus the new entry, against the budget up to the end of that month. Fee entries and automatic tax journals are never held. Only the Finance Head can change this.">
          {(isHead || isOwner) ? (
            <ActionForm action={setBudgetStop} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="id" value={budget.id} />
              <div><label htmlFor="stop-mode" className={labelCls}>Rule</label>
                <select required id="stop-mode" name="mode" defaultValue={budget.hard_stop} className={inputCls}>
                  <option value="off">Warn only (the posting screen shows a warning)</option>
                  <option value="approval">Ask a second person to approve the overspend</option>
                  <option value="block">Refuse the posting</option>
                </select></div>
              <Submit className={btnGhost} pending="Saving">Save</Submit>
              {budget.status === "draft" && <p className="text-[12.5px] text-cx-muted">It takes effect when this budget is approved.</p>}
            </ActionForm>
          ) : <p className="text-[13.5px] text-cx-text-2">{budget.hard_stop === "block" ? "Postings that pass the budget are refused." : budget.hard_stop === "approval" ? "Postings that pass the budget wait for a second person to approve." : "Warning only."}</p>}
        </Section>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush title="Lines (yearly totals)">
          {rows.length ? (
            <Table head={[{ label: "Account" }, { label: "Cost centre" }, { label: "Fund" }, { label: "Year", right: true }, { label: "" }]}>
              {rows.map((r) => (
                <tr key={`${r.account_id}-${r.cc}-${r.fund}`}>
                  <td className={td}>{an.get(r.account_id)?.code} {an.get(r.account_id)?.name}</td><td className={td}>{r.cc ? cn.get(r.cc) : ""}</td><td className={td}>{r.fund ? fnm.get(r.fund) : ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.total)}</td>
                  <td className={`${td} text-right`}>
                    {draft && canWrite && (
                      <ActionForm action={removeBudgetLine}>
                        <input type="hidden" name="budget_id" value={budget.id} /><input type="hidden" name="account_id" value={r.account_id} />
                        <input type="hidden" name="cost_centre_id" value={r.cc ?? ""} /><input type="hidden" name="fund_id" value={r.fund ?? ""} />
                        <Submit className={btnQuiet} pending="...">Remove</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No lines yet. Add the first one.</Empty>}
        </Section>
        {draft && canWrite && (
          <Section title="Add or change a line" desc="The yearly amount is spread over April to March to the paisa.">
            <ActionForm action={setBudgetLine} reset className="space-y-3">
              <input type="hidden" name="budget_id" value={budget.id} />
              <div><label htmlFor="account_id" className={labelCls}>Account</label>
                <select id="account_id" name="account_id" required className={inputCls}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
              {dims.costCentres.length > 0 && <div><label htmlFor="cost_centre_id" className={labelCls}>Cost centre</label>
                <select id="cost_centre_id" name="cost_centre_id" defaultValue="" className={inputCls}><option value="">All</option>{dims.costCentres.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
              {dims.funds.length > 0 && <div><label htmlFor="fund_id" className={labelCls}>Fund</label>
                <select id="fund_id" name="fund_id" defaultValue="" className={inputCls}><option value="">All</option>{dims.funds.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
              <div><label htmlFor="annual" className={labelCls}>Amount for the year</label><input id="annual" name="annual" required inputMode="decimal" className={inputCls} /></div>
              <div><label htmlFor="weights" className={labelCls}>Monthly shares (optional)</label><input id="weights" name="weights" placeholder="12 numbers, April first, e.g. 3 3 1 1 ..." className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Saving">Save line</Submit>
            </ActionForm>
          </Section>
        )}
      </div>

      <Section flush title="Budget against actual" desc="Positive variance is favourable: less spent than planned, or more income than planned."
        right={<a href={`/api/f-report?r=budget&id=${budget.id}&from=${from}&to=${to}&dim=${dim}`} className={btnGhost}>Download CSV</a>}>
        <div className="flex flex-wrap items-end gap-3 px-5 py-3">
          <nav className="flex gap-3 text-[13px]" aria-label="Group by">
            {([["account", "By account"], ["cost_centre", "By cost centre"], ["fund", "By fund"]] as const).map(([k, t]) => <Link key={k} href={q({ dim: k })} className={dim === k ? "font-medium text-cx-text underline" : linkCls}>{t}</Link>)}
          </nav>
          <form className="flex items-end gap-2" action={`/budgets/${budget.id}`}>
            <input type="hidden" name="dim" value={dim} />
            <div><label htmlFor="from" className={labelCls}>From</label><input id="from" name="from" type="date" defaultValue={from} className={inputCls} /></div>
            <div><label htmlFor="to" className={labelCls}>To</label><input id="to" name="to" type="date" defaultValue={to} className={inputCls} /></div>
            <button className={btnGhost}>Show</button>
          </form>
        </div>
        {report.length ? (
          <Table head={[{ label: dim === "account" ? "Account" : dim === "fund" ? "Fund" : "Cost centre" }, { label: "Type" }, { label: "Budget", right: true }, { label: "Actual", right: true }, { label: "Variance", right: true }, { label: "Used %", right: true }]}>
            {report.map((r, i) => (
              <tr key={i}><td className={td}>{r.code} {r.name}</td><td className={td}>{r.root_type}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(r.budget)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.actual)}</td>
                <td className={`${td} text-right tabular-nums ${Number(r.variance) < 0 ? "text-cx-bad" : ""}`}>{amt(r.variance)}</td>
                <td className={`${td} text-right tabular-nums`}>{r.pct ?? ""}</td></tr>
            ))}
          </Table>
        ) : <Empty>Nothing to compare in this period.</Empty>}
      </Section>
    </div>
  );
}
