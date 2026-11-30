import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST } from "@/lib/format";

const q = (v: unknown) => {
  const t = v == null ? "" : String(v);
  const s = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t; // a spreadsheet must never run a cell as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// The bank reconciliation statement as a CSV: the summary, then the open book entries and the open statement lines.
export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx.setUp || !ctx.hasAny(["owner", "finance_head", "accountant", "approver", "auditor"])) return new Response("Not allowed.", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const acct = sp.get("acct") ?? "", date = sp.get("date") ?? "";
  if (!/^\d{1,15}$/.test(acct) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + "T00:00:00Z"))) return new Response("Bad request.", { status: 400 });
  const l = loose(ctx.db);
  const { data: bank } = await l.from("bank_account").select("label").eq("org_id", ctx.org.id).eq("id", Number(acct)).maybeSingle();
  if (!bank) return new Response("Not found.", { status: 404 });
  const { data: b, error } = await l.rpc("bank_brs", { p_bank: Number(acct), p_date: date });
  if (error || !b) return new Response("Could not run the statement.", { status: 400 });
  const num = (x: unknown) => Number(x ?? 0).toFixed(2);
  const out: string[][] = [
    ["Bank reconciliation statement"], [bank.label, `As on ${date}`], [],
    ["Balance as per books", num(b.book_balance)],
    ["Add: payments issued but not yet cleared", num(b.issued_not_cleared)],
    ["Less: deposits recorded but not yet credited", num(b.deposits_not_credited)],
    ["Add: bank credits not in books", num(b.bank_credits_not_in_books)],
    ["Less: bank debits not in books", num(b.bank_debits_not_in_books)],
    ["Opening balance gap", num(b.opening_gap)],
    ["Balance as per bank (worked out)", num(b.balance_by_books_adjusted)],
    ["Balance as per bank statement", num(b.statement_balance)],
    ["Difference", num(b.difference)], [],
    ["In the books, not cleared by the bank"], ["Date", "Voucher", "Reference", "Party", "Payments", "Deposits"],
    ...((b.book_list ?? []) as Record<string, unknown>[]).map((r) => [String(r.date), String(r.number ?? ""), String(r.reference ?? ""), String(r.party ?? ""), num(r.credit), num(r.debit)]), [],
    ["In the bank statement, not matched to the books"], ["Date", "Description", "Reference", "Debit", "Credit", "Status"],
    ...((b.bank_list ?? []) as Record<string, unknown>[]).map((r) => [String(r.date), String(r.description ?? ""), String(r.reference ?? ""), num(r.debit), num(r.credit), String(r.status ?? "")]),
  ];
  await l.rpc("audit_event", { p_org: ctx.org.id, p_kind: "export", p_action: "exported", p_entity: "brs", p_entity_id: acct, p_label: `BRS ${bank.label} as on ${date}` });
  return new Response("﻿" + out.map((r) => r.map(q).join(",")).join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="brs-${date || todayIST()}.csv"`, "Cache-Control": "no-store" },
  });
}
