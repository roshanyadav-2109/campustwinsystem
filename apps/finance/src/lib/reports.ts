import "server-only";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST, fyOf, KIND_LABEL } from "@/lib/format";

type Db = Ctx["db"];

// One shape for every report, so the screen, the CSV and the print view all come from the same rows.
export type Cell = string | number | null;
export type Row = { cells: Cell[]; kind?: "section" | "total" | "plain"; href?: string };
export type Report = { title: string; sub: string; head: { label: string; right?: boolean; money?: boolean }[]; rows: Row[]; note?: string; truncated?: boolean };

export const REPORTS = [
  ["tb", "All balances (trial balance)"], ["pl", "Profit and loss"], ["bs", "Balance sheet"], ["rp", "Receipts and payments"],
  ["cash", "Cash book"], ["bank", "Bank book"], ["day", "Every entry, by day"], ["ledger", "One account"],
  ["cc", "By department"], ["campus", "By campus"], ["fund", "By fund"], ["gst", "GST summary"],
  ["cf", "Cash in and out"], ["ratio", "Health check"], ["ar", "Who owes you"], ["ap", "Who you owe"],
  ["cat", "By department group"], ["int", "Interest on late money"], ["pdc", "Cheques for a later date"], ["fx", "Other currencies"],
] as const;
// Reports that show a position on one date rather than a period.
export const AS_ON_KEYS: string[] = ["bs", "ar", "ap", "int", "pdc", "fx"];
export type ReportKey = (typeof REPORTS)[number][0];
export const isReportKey = (s: string | undefined): s is ReportKey => REPORTS.some((r) => r[0] === s);

export type Params = {
  from: string; to: string; account: number | null; party: number | null; cc: number | null; fund: number | null;
  // 0895: one campus (its school id), 0 = postings with no campus, null = every campus
  campus: number | null;
  fmt: "standard" | "trust"; prev: boolean; kinds: string[] | null; page: number;
};
export const PAGE_ROWS = 1000;

const KINDS = ["sales_invoice", "purchase_bill", "receipt", "payment", "journal", "contra", "credit_note", "debit_note"];
export const DAY_KINDS = KINDS;
const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const num = (s?: string) => (s && /^\d+$/.test(s) ? Number(s) : null);
export function parseParams(sp: Record<string, string | undefined>): { key: ReportKey; p: Params } {
  const today = todayIST();
  const to = isDay(sp.to) ? sp.to! : today;
  const from = isDay(sp.from) && sp.from! <= to ? sp.from! : fyOf(to).start;
  return {
    key: isReportKey(sp.r) ? sp.r : "tb",
    p: {
      from, to, account: num(sp.account), party: num(sp.party), cc: num(sp.cc), fund: num(sp.fund), campus: num(sp.campus),
      fmt: sp.fmt === "trust" ? "trust" : "standard", prev: sp.prev === "1",
      kinds: sp.kind && KINDS.includes(sp.kind) ? [sp.kind] : null, page: Math.max(1, Number(sp.page) || 1),
    },
  };
}

const n = (v: unknown) => Number(v ?? 0);
const r2 = (x: number) => Math.round(x * 100) / 100;
const M = { right: true, money: true } as const;
const dayBefore = (d: string, years: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCFullYear(x.getUTCFullYear() - years); return x.toISOString().slice(0, 10); };
// a figure that was filtered by cost centre or fund must open its ledger with the same filter, or it will not add up
const dim = (p: Params) => (p.cc ? `&cc=${p.cc}` : "") + (p.fund ? `&fund=${p.fund}` : "") + (p.campus != null ? `&campus=${p.campus}` : "");
const period = (p: Params) => `${fmtDate(p.from)} to ${fmtDate(p.to)}`;

export async function loadReport(db: Db, org: string, key: ReportKey, p: Params): Promise<Report> {
  const l = loose(db);
  const call = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await l.rpc(fn, args);
    if (error) throw new Error(error.message);
    return (data ?? []) as Record<string, unknown>[];
  };

  if (key === "tb") {
    const d = await call("rpt_trial_balance", { p_org: org, p_from: p.from, p_to: p.to });
    const rows: Row[] = d.filter((r) => n(r.opening) || n(r.debit) || n(r.credit) || n(r.closing)).map((r) => {
      const o = n(r.opening), c = n(r.closing);
      return { cells: [String(r.code), String(r.name), o > 0 ? o : null, o < 0 ? -o : null, n(r.debit) || null, n(r.credit) || null, c > 0 ? c : null, c < 0 ? -c : null],
        href: r.account_id ? `/reports?r=ledger&account=${r.account_id}&from=${p.from}&to=${p.to}` : undefined };
    });
    const sum = (i: number) => r2(rows.reduce((s, r) => s + n(r.cells[i]), 0));
    rows.push({ kind: "total", cells: ["", "Total", sum(2), sum(3), sum(4), sum(5), sum(6), sum(7)] });
    const bal = sum(6) === sum(7);
    return { title: "All balances (trial balance)", sub: period(p), rows, note: bal ? "Debits equal credits." : `Out of balance by ${amt(Math.abs(sum(6) - sum(7)))}.`,
      head: [{ label: "Code" }, { label: "Account" }, { label: "Opening Dr", ...M }, { label: "Opening Cr", ...M }, { label: "Debit", ...M }, { label: "Credit", ...M }, { label: "Closing Dr", ...M }, { label: "Closing Cr", ...M }] };
  }

  if (key === "pl") {
    const trust = p.fmt === "trust";
    const prevFrom = p.prev ? dayBefore(p.from, 1) : null, prevTo = p.prev ? dayBefore(p.to, 1) : null;
    const d = p.campus != null
      ? await call("rpt_pnl_campus", { p_org: org, p_from: p.from, p_to: p.to, p_campus: p.campus, p_cc: p.cc, p_fund: p.fund, p_prev_from: prevFrom, p_prev_to: prevTo })
      : await call("rpt_pnl", { p_org: org, p_from: p.from, p_to: p.to, p_cc: p.cc, p_fund: p.fund, p_prev_from: prevFrom, p_prev_to: prevTo });
    const rows: Row[] = [];
    const tot: Record<string, [number, number]> = { income: [0, 0], expense: [0, 0] };
    for (const root of ["income", "expense"] as const) {
      rows.push({ kind: "section", cells: [root === "income" ? (trust ? "Income" : "Income") : (trust ? "Expenditure" : "Expenses"), null, null] });
      let group = "";
      for (const r of d.filter((x) => x.root_type === root)) {
        const g = String(r.group_name ?? "");
        if (g && g !== group) { rows.push({ kind: "section", cells: [`  ${g}`, null, null] }); group = g; }
        rows.push({ cells: [`${r.name}`, n(r.amount), p.prev ? n(r.prev_amount) : null], href: `/reports?r=ledger&account=${r.account_id}&from=${p.from}&to=${p.to}${dim(p)}` });
        tot[root][0] += n(r.amount); tot[root][1] += n(r.prev_amount);
      }
      rows.push({ kind: "total", cells: [root === "income" ? "Total income" : trust ? "Total expenditure" : "Total expenses", r2(tot[root][0]), p.prev ? r2(tot[root][1]) : null] });
    }
    const res = r2(tot.income[0] - tot.expense[0]), resP = r2(tot.income[1] - tot.expense[1]);
    rows.push({ kind: "total", cells: [res >= 0 ? (trust ? "Surplus of income over expenditure" : "Net profit") : (trust ? "Deficit of expenditure over income" : "Net loss"), Math.abs(res), p.prev ? Math.abs(resP) : null] });
    return { title: trust ? "Income and expenditure" : "Profit and loss", sub: period(p) + (p.prev ? " compared with the year before" : ""), rows,
      note: trust ? "Accrual basis. Purchases of assets and repayments of funds are not income or expenditure." : undefined,
      head: [{ label: "" }, { label: "Amount", ...M }, ...(p.prev ? [{ label: "Year before", ...M }] : [{ label: "" }])] };
  }

  if (key === "bs") {
    const trust = p.fmt === "trust";
    const d = await call("rpt_balance_sheet", { p_org: org, p_as_on: p.to, p_format: p.fmt });
    const rows: Row[] = [];
    let ta = 0, tl = 0;
    const bySort = new Map<number, Record<string, unknown>[]>();
    for (const r of d) bySort.set(n(r.sort), [...(bySort.get(n(r.sort)) ?? []), r]);
    const block = (sorts: number[], total: (v: number) => void) => {
      for (const s of sorts) {
        const list = bySort.get(s);
        if (!list?.length) continue;
        rows.push({ kind: "section", cells: [String(list[0].section), null] });
        let sub = 0;
        for (const r of list) {
          rows.push({ cells: [`${r.name}${r.code && !r.account_id ? ` (${r.code})` : ""}`, n(r.amount)], href: r.account_id ? `/reports?r=ledger&account=${r.account_id}&to=${p.to}` : undefined });
          sub += n(r.amount);
        }
        rows.push({ kind: "total", cells: [`Total ${String(list[0].section).toLowerCase()}`, r2(sub)] });
        total(sub);
      }
    };
    rows.push({ kind: "section", cells: [trust ? "What the institution owns" : "Assets", null] });
    block([10, 20], (v) => (ta += v));
    rows.push({ kind: "total", cells: ["Total assets", r2(ta)] });
    rows.push({ kind: "section", cells: [trust ? "Funds and liabilities" : "Liabilities and funds", null] });
    block([30, 40, 45, 50], (v) => (tl += v));
    rows.push({ kind: "total", cells: [trust ? "Total funds and liabilities" : "Total liabilities and funds", r2(tl)] });
    return { title: trust ? "Balance sheet (trust format)" : "Balance sheet", sub: `As on ${fmtDate(p.to)}`, rows,
      note: r2(ta) === r2(tl) ? "Assets equal liabilities and funds." : `Out of balance by ${amt(Math.abs(ta - tl))}.`,
      head: [{ label: "" }, { label: "Amount", ...M }] };
  }

  if (key === "rp") {
    const d = await call("rpt_receipts_payments", { p_org: org, p_from: p.from, p_to: p.to });
    const rows: Row[] = [];
    const part = (side: string, title: string, totalLabel?: string, extra = 0) => {
      const list = d.filter((r) => r.side === side);
      rows.push({ kind: "section", cells: [title, null] });
      for (const r of list) rows.push({ cells: [String(r.name), n(r.amount)], href: `/reports?r=ledger&account=${r.account_id}&from=${p.from}&to=${p.to}` });
      const t = r2(list.reduce((s, r) => s + n(r.amount), 0));
      if (totalLabel) rows.push({ kind: "total", cells: [totalLabel, r2(t + extra)] });
      return t;
    };
    const op = part("opening", "Opening cash and bank balances");
    const rc = part("receipt", "Receipts", "Total receipts", op);
    const pm = part("payment", "Payments");
    const cl = part("closing", "Closing cash and bank balances");
    rows.splice(rows.findIndex((r) => r.cells[0] === "Closing cash and bank balances"), 0, { kind: "total", cells: ["Total payments and closing balances", r2(pm + cl)] });
    return { title: "Receipts and payments", sub: period(p), rows,
      note: r2(op + rc) === r2(pm + cl) ? "Receipts with the opening balance equal payments with the closing balance. Transfers between your own bank and cash accounts are left out." : "The two sides differ; check for entries touching cash or bank that are not receipts or payments.",
      head: [{ label: "" }, { label: "Amount", ...M }] };
  }

  if (key === "cash" || key === "bank" || key === "ledger") {
    if (key === "ledger" && !p.account) return { title: "Account ledger", sub: "Choose an account", rows: [], head: [{ label: "" }] };
    const d = await call(key === "ledger" && p.campus != null ? "rpt_ledger_campus" : "rpt_ledger", {
      p_org: org, p_from: p.from, p_to: p.to, p_account: p.account, p_type: key === "ledger" ? null : key,
      p_party: p.party, p_cc: p.cc, p_fund: p.fund, p_limit: PAGE_ROWS + 1, p_offset: (p.page - 1) * PAGE_ROWS,
      ...(key === "ledger" && p.campus != null ? { p_campus: p.campus } : {}),
    });
    const truncated = d.length > PAGE_ROWS;
    const rows: Row[] = [];
    let acct = "";
    for (const r of d.slice(0, PAGE_ROWS)) {
      if (String(r.name) !== acct) { acct = String(r.name); if (key !== "ledger" && !p.account) rows.push({ kind: "section", cells: [null, acct, null, null, null, null, null] }); }
      const bal = n(r.balance);
      if (r.row_type === "opening") {
        rows.push({ cells: [fmtDate(p.from), "Opening balance", null, null, null, Math.abs(bal), bal >= 0 ? "Dr" : "Cr"] });
      } else {
        const parts = [r.party_name, r.counter, r.narration].filter(Boolean).map(String);
        rows.push({ cells: [fmtDate(String(r.date)), `${KIND_LABEL[String(r.voucher_kind)] ?? ""} ${r.voucher_number ?? ""}${r.is_reversal ? " (cancelled)" : ""}${parts.length ? ` - ${parts.join(", ")}` : ""}`, n(r.debit) || null, n(r.credit) || null, null, Math.abs(bal), bal >= 0 ? "Dr" : "Cr"],
          href: r.voucher_id ? `/v/${r.voucher_id}` : undefined });
      }
    }
    const name = key === "cash" ? "Cash book" : key === "bank" ? "Bank book" : `Ledger: ${d[0]?.code ?? ""} ${d[0]?.name ?? ""}`.trim();
    return { title: name, sub: period(p), rows, truncated, head: [{ label: "Date" }, { label: "Particulars" }, { label: "Debit", ...M }, { label: "Credit", ...M }, { label: "" }, { label: "Balance", ...M }, { label: "" }] };
  }

  if (key === "day") {
    const d = await call("rpt_day_book", { p_org: org, p_from: p.from, p_to: p.to, p_kinds: p.kinds, p_limit: PAGE_ROWS + 1, p_offset: (p.page - 1) * PAGE_ROWS });
    const rows: Row[] = d.slice(0, PAGE_ROWS).map((r) => ({
      cells: [fmtDate(String(r.date)), String(r.number ?? ""), KIND_LABEL[String(r.kind)] ?? String(r.kind), r.party_name ? String(r.party_name) : null, r.narration ? String(r.narration) : null, n(r.amount) || null, r.status === "cancelled" ? "Cancelled" : null],
      href: `/v/${r.voucher_id}`,
    }));
    return { title: "Day book", sub: period(p), rows, truncated: d.length > PAGE_ROWS,
      head: [{ label: "Date" }, { label: "Number" }, { label: "Type" }, { label: "Person or company" }, { label: "Note" }, { label: "Amount", ...M }, { label: "" }] };
  }

  if (key === "cc") {
    const d = await call("rpt_cost_centre_summary", { p_org: org, p_from: p.from, p_to: p.to, p_fund: p.fund });
    const rows: Row[] = d.map((r) => ({ cells: [String(r.code), String(r.name), r.category ? String(r.category) : null, n(r.income) || null, n(r.expense) || null, n(r.net)],
      href: r.cost_centre_id ? `/reports?r=pl&cc=${r.cost_centre_id}&from=${p.from}&to=${p.to}${p.fund ? `&fund=${p.fund}` : ""}` : undefined }));
    const sum = (i: number) => r2(rows.reduce((s, r) => s + n(r.cells[i]), 0));
    rows.push({ kind: "total", cells: ["", "Total", null, sum(3), sum(4), sum(5)] });
    return { title: "Department statement", sub: period(p), rows, head: [{ label: "Code" }, { label: "Department" }, { label: "Category" }, { label: "Income", ...M }, { label: "Expense", ...M }, { label: "Surplus", ...M }] };
  }

  if (key === "campus") {
    const d = await call("rpt_campus_summary", { p_org: org, p_from: p.from, p_to: p.to });
    const rows: Row[] = d.map((r) => ({ cells: [String(r.name), n(r.income) || null, n(r.expense) || null, n(r.net)],
      href: `/reports?r=pl&campus=${r.school_id ?? 0}&from=${p.from}&to=${p.to}` }));
    const sum = (i: number) => r2(rows.reduce((s, r) => s + n(r.cells[i]), 0));
    rows.push({ kind: "total", cells: ["Total", sum(1), sum(2), sum(3)] });
    return { title: "Income and expense by campus", sub: period(p), rows, head: [{ label: "Campus" }, { label: "Income", ...M }, { label: "Expense", ...M }, { label: "Surplus", ...M }] };
  }

  if (key === "fund") {
    const d = await call("rpt_fund_summary", { p_org: org, p_from: p.from, p_to: p.to });
    const rows: Row[] = d.map((r) => ({ cells: [String(r.code), String(r.name), String(r.kind ?? ""), n(r.opening), n(r.income) || null, n(r.expense) || null, n(r.closing)],
      href: r.fund_id ? `/reports?r=pl&fund=${r.fund_id}&from=${p.from}&to=${p.to}` : undefined }));
    return { title: "Fund statement", sub: period(p), rows, head: [{ label: "Code" }, { label: "Fund" }, { label: "Kind" }, { label: "At start", ...M }, { label: "Income", ...M }, { label: "Expense", ...M }, { label: "Closing", ...M }] };
  }

  if (key === "cf") {
    const d = await call("rpt_cash_flow", { p_org: org, p_from: p.from, p_to: p.to });
    const rows: Row[] = [];
    const secs: [string, string][] = [["Operating", "Cash from operations"], ["Investing", "Cash from investing"], ["Financing", "Cash from financing"], ["Summary", "Summary"]];
    for (const [sec, title] of secs) {
      const list = d.filter((r) => r.section === sec);
      if (!list.length) continue;
      rows.push({ kind: "section", cells: [title, null] });
      for (const r of list) rows.push({ cells: [String(r.label), n(r.amount)] });
      if (sec !== "Summary") rows.push({ kind: "total", cells: [`Net ${title.toLowerCase()}`, r2(list.reduce((s, r) => s + n(r.amount), 0))] });
    }
    const diff = d.find((r) => n(r.sort) === 53);
    return { title: "Cash flow statement", sub: period(p), rows, head: [{ label: "" }, { label: "Amount", ...M }],
      note: diff && n(diff.amount) !== 0 ? `The statement differs from the books by ${amt(Math.abs(n(diff.amount)))}.` : "Indirect method. The statement agrees with the movement in cash and bank." };
  }

  if (key === "ratio") {
    const d = await call("rpt_ratios", { p_org: org, p_from: p.from, p_to: p.to });
    const unit: Record<string, string> = { times: "x", percent: "%", days: " days", months: " months" };
    const rows: Row[] = d.map((r) => ({ cells: [String(r.label), String(r.unit) === "rupees" ? amt(n(r.value)) : `${n(r.value)}${unit[String(r.unit)] ?? ""}`, r.note ? String(r.note) : null] }));
    return { title: "Ratio analysis", sub: period(p), rows, head: [{ label: "Ratio" }, { label: "Value", right: true }, { label: "What it shows" }] };
  }

  if (key === "ar" || key === "ap") {
    const d = await call("rpt_ageing", { p_org: org, p_kind: key === "ar" ? "receivable" : "payable", p_as_on: p.to });
    const B = ["Not yet due", "1 to 30 days", "31 to 60 days", "61 to 90 days", "Over 90 days"];
    const bucket = (days: number) => (days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4);
    const by = new Map<string, { id: number | null; name: string; b: number[] }>();
    for (const r of d) {
      const k = String(r.party_id ?? "none");
      const e = by.get(k) ?? { id: r.party_id == null ? null : n(r.party_id), name: String(r.party), b: [0, 0, 0, 0, 0] };
      e.b[bucket(n(r.days_over))] += n(r.balance); by.set(k, e);
    }
    const rows: Row[] = [...by.values()].map((e) => ({ cells: [e.name, ...e.b.map((x) => x || null), r2(e.b.reduce((a, c) => a + c, 0))], href: e.id ? `/statements/${e.id}` : undefined }));
    const tot = [0, 1, 2, 3, 4].map((i) => r2([...by.values()].reduce((s, e) => s + e.b[i], 0)));
    rows.push({ kind: "total", cells: ["Total", ...tot, r2(tot.reduce((a, c) => a + c, 0))] });
    return { title: key === "ar" ? "Who owes you" : "Who you owe", sub: `As on ${fmtDate(p.to)}, by days past the due date`, rows,
      note: "Open amounts on recorded invoices and bills, after payments and receipts up to this date. Click a name for the statement.",
      head: [{ label: key === "ar" ? "Customer" : "Vendor" }, ...B.map((label) => ({ label, ...M })), { label: "Total", ...M }] };
  }

  if (key === "cat") {
    const d = await call("rpt_cost_category_summary", { p_org: org, p_from: p.from, p_to: p.to, p_fund: p.fund });
    const rows: Row[] = [];
    let cat: string | null = null, buf: Row[] = [];
    const flush = () => {
      if (cat === null) return;
      const sum = (i: number) => r2(buf.reduce((s, r) => s + n(r.cells[i]), 0));
      rows.push({ kind: "section", cells: [cat, null, sum(2) || null, sum(3) || null, sum(4)] }, ...buf);
    };
    for (const r of d) {
      if (String(r.category) !== cat) { flush(); cat = String(r.category); buf = []; }
      buf.push({ cells: [`  ${r.name}`, String(r.code), n(r.income) || null, n(r.expense) || null, n(r.net)], href: r.cost_centre_id ? `/reports?r=pl&cc=${r.cost_centre_id}&from=${p.from}&to=${p.to}${p.fund ? `&fund=${p.fund}` : ""}` : undefined });
    }
    flush();
    const tot = (f: string) => r2(d.reduce((s, r) => s + n(r[f]), 0));
    rows.push({ kind: "total", cells: ["Total", null, tot("income"), tot("expense"), tot("net")] });
    return { title: "Groups of departments", sub: period(p), rows, head: [{ label: "Category and department" }, { label: "Code" }, { label: "Income", ...M }, { label: "Expense", ...M }, { label: "Surplus", ...M }],
      note: "Click a department for its profit and loss, then an account for its ledger." };
  }

  if (key === "int") {
    const rows: Row[] = [];
    for (const [k, title] of [["receivable", "Customers: interest you can charge"], ["payable", "Vendors: interest they can charge you"]] as const) {
      const d = await call("interest_preview", { p_org: org, p_as_on: p.to, p_kind: k, p_party: null });
      if (!d.length) continue;
      rows.push({ kind: "section", cells: [title, null, null, null, null, null, null, null, null] });
      for (const r of d) rows.push({ cells: [String(r.party), String(r.number), fmtDate(String(r.due_date)), `${n(r.rate)}%`, String(n(r.days_open)), n(r.open_amount), n(r.interest_total), n(r.charged) || null, n(r.interest_due)], href: `/v/${r.voucher_id}` });
    }
    return { title: "Interest on late money invoices and bills", sub: `As on ${fmtDate(p.to)}. Simple interest from the due date, after the grace days`, rows,
      note: "Open the Interest screen to make the interest notes. A second run charges only the days since the last one.",
      head: [{ label: "Person or company" }, { label: "Document" }, { label: "Due" }, { label: "Rate", right: true }, { label: "Days", right: true }, { label: "Still open", ...M }, { label: "Interest to date", ...M }, { label: "Already charged", ...M }, { label: "Due now", ...M }] };
  }

  if (key === "pdc") {
    const d = await call("rpt_pdc", { p_org: org, p_as_on: p.to });
    const label: Record<string, string> = { pending: "Not yet due", matured: "Fallen due", bounced: "Bounced" };
    const rows: Row[] = d.map((r) => ({ cells: [`${r.cheque_no}${r.drawn_bank ? ` (${r.drawn_bank})` : ""}`, String(r.party), r.kind === "received" ? "Received" : "Issued", String(r.bank), fmtDate(String(r.cheque_date)),
      r.status === "pending" ? String(n(r.days_to_due)) : null, n(r.amount), label[String(r.status)] ?? String(r.status), r.voucher_number ? `${r.voucher_number}${r.voucher_status === "draft" ? " (draft)" : ""}` : r.bounce_reason ? String(r.bounce_reason) : null],
      href: r.voucher_id ? `/v/${r.voucher_id}` : "/pdc" }));
    const open = r2(d.filter((r) => r.status === "pending").reduce((s, r) => s + n(r.amount) * (r.kind === "received" ? 1 : -1), 0));
    return { title: "Cheques for a later date", sub: `As on ${fmtDate(p.to)}`, rows, head: [{ label: "Cheque" }, { label: "Person or company" }, { label: "Type" }, { label: "Bank account" }, { label: "Cheque date" }, { label: "Days to go", right: true }, { label: "Amount", ...M }, { label: "Status" }, { label: "Receipt or payment" }],
      note: `Cheques not yet due net to ${amt(open)} (received less issued). They enter the books on the cheque date.` };
  }

  if (key === "fx") {
    const d = await call("rpt_forex_open", { p_org: org, p_as_on: p.to, p_kind: null });
    const rows: Row[] = d.map((r) => ({ cells: [String(r.number), String(r.party), String(r.currency), n(r.fc_total), n(r.fc_open), String(n(r.rate)), n(r.inr_open), r.closing_rate == null ? "No rate" : String(n(r.closing_rate)), r.unrealised == null ? null : n(r.unrealised)], href: `/v/${r.voucher_id}` }));
    const un = r2(d.reduce((s, r) => s + n(r.unrealised), 0));
    rows.push({ kind: "total", cells: ["Total", null, null, null, null, null, r2(d.reduce((s, r) => s + n(r.inr_open), 0)), null, un] });
    return { title: "Foreign-currency outstanding", sub: `As on ${fmtDate(p.to)}`, rows, head: [{ label: "Document" }, { label: "Person or company" }, { label: "Currency" }, { label: "Foreign total", ...M }, { label: "Foreign open", ...M }, { label: "Rate then", right: true }, { label: "Rupees carried", ...M }, { label: "Closing rate", right: true }, { label: "Unrealised gain or loss", ...M }],
      note: "A positive figure is a gain. Revalue and post it on the Other currencies screen; it reverses the next day." };
  }

  // gst
  const g = await call("gst_summary", { p_org: org, p_from: p.from, p_to: p.to });
  const rows: Row[] = g.map((r) => ({ cells: [r.side === "output" ? "On sales (output)" : "On purchases (input)", `${n(r.tax_rate)}%`, n(r.taxable), n(r.cgst) || null, n(r.sgst) || null, n(r.igst) || null], href: `/gst` }));
  return { title: "GST summary", sub: period(p), rows, head: [{ label: "" }, { label: "Rate", right: true }, { label: "Taxable value", ...M }, { label: "CGST", ...M }, { label: "SGST", ...M }, { label: "IGST", ...M }] };
}

// ------------------------------------------------------------ CSV
const csvCell = (c: Cell, money: boolean) => {
  if (c == null) return "";
  if (typeof c === "number") return money ? c.toFixed(2) : String(c);
  const s = /^[=+\-@\t\r]/.test(c) ? `'${c}` : c; // a spreadsheet must never run a cell as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsv(r: Report): string {
  const lines = [[r.title], [r.sub], r.head.map((h) => h.label)].map((x) => x.map((c) => csvCell(c, false)).join(","));
  for (const row of r.rows) lines.push(row.cells.map((c, i) => csvCell(typeof c === "string" ? c.replace(/^\s+/, "") : c, !!r.head[i]?.money)).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}
