import Link from "next/link";
import { bankCtx } from "@/lib/bank/ctx";
import { BANKS } from "@/lib/bank/maps";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addBankAccount, setOpening } from "./actions";

export const metadata = { title: "Bank accounts" };

type Acct = { id: number; account_id: number; label: string; bank_name: string | null; bank_account_no: string | null; ifsc: string | null; statement_format: string; pay_format: string; opening_balance: number | null; opening_date: string | null };
const mask = (s: string | null) => (s ? "XXXX" + s.slice(-4) : "");

export default async function Page() {
  const ctx = await bankCtx("view");
  const l = loose(ctx.db);
  const [{ data: accts }, { data: ledger }] = await Promise.all([
    l.from("bank_account").select("id, account_id, label, bank_name, bank_account_no, ifsc, statement_format, pay_format, opening_balance, opening_date").eq("org_id", ctx.org.id).order("label"),
    l.from("account").select("id, code, name").eq("org_id", ctx.org.id).eq("account_type", "bank").eq("active", true).order("code"),
  ]);
  const rows = (accts ?? []) as Acct[];
  const open = await Promise.all(rows.map((r) => l.from("bank_statement_line").select("id", { count: "exact", head: true }).eq("bank_account_id", r.id).eq("status", "open")));
  const lastLine = await Promise.all(rows.map((r) => l.from("bank_statement_line").select("txn_date").eq("bank_account_id", r.id).order("txn_date", { ascending: false }).limit(1)));
  const used = new Set(rows.map((r) => r.account_id));
  const free = ((ledger ?? []) as { id: number; code: string; name: string }[]).filter((a) => !used.has(a.id));
  const nameOf = (id: number) => { const a = ((ledger ?? []) as { id: number; code: string; name: string }[]).find((x) => x.id === id); return a ? `${a.code} ${a.name}` : ""; };
  return (
    <div>
      <PageHeader title="Bank accounts" sub="Each real bank account is tied to one bank ledger account. Import its statement, match it to the books, and reconcile." />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Section flush>
          {rows.length ? (
            <Table head={[{ label: "Account" }, { label: "Ledger" }, { label: "Bank account no." }, { label: "Statement up to" }, { label: "To match", right: true }, { label: "" }]}>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td className={td}><span className="font-medium text-cx-text">{r.label}</span>{r.bank_name ? <span className="text-cx-muted"> {r.bank_name}</span> : null}</td>
                  <td className={td}>{nameOf(r.account_id)}</td>
                  <td className={td}>{mask(r.bank_account_no)}{r.ifsc ? ` ${r.ifsc}` : ""}</td>
                  <td className={td}>{lastLine[i].data?.[0]?.txn_date ? fmtDate(lastLine[i].data[0].txn_date) : "No statement yet"}</td>
                  <td className={`${td} text-right tabular-nums`}>{open[i].count ?? 0}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    {ctx.manage && <Link href={`/bank/import?acct=${r.id}`} className={linkCls}>Import</Link>}{ctx.manage ? " · " : ""}
                    <Link href={`/bank/match?acct=${r.id}`} className={linkCls}>Match</Link> · <Link href={`/bank/reconcile?acct=${r.id}`} className={linkCls}>Reconcile</Link>
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No bank account is set up yet.{ctx.manage ? " Add the first one on the right." : ""}</Empty>}
        </Section>
        {ctx.manage && (
          <div className="space-y-4">
            <Section title="Add a bank account" desc={free.length ? undefined : "Every bank-type ledger account already has one. Add a bank account in the chart of accounts first."}>
              {free.length > 0 && (
                <ActionForm action={addBankAccount} reset className="grid gap-3">
                  <div><label className={labelCls} htmlFor="b-acct">Ledger account</label>
                    <select id="b-acct" name="account_id" className={inputCls} required>{free.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
                  <div><label className={labelCls} htmlFor="b-label">Name</label><input id="b-label" name="label" className={inputCls} placeholder="Main current account" required /></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className={labelCls} htmlFor="b-bank">Bank</label><input id="b-bank" name="bank_name" className={inputCls} /></div>
                    <div><label className={labelCls} htmlFor="b-br">Branch</label><input id="b-br" name="branch" className={inputCls} /></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className={labelCls} htmlFor="b-no">Account number</label><input id="b-no" name="bank_account_no" className={inputCls} /></div>
                    <div><label className={labelCls} htmlFor="b-ifsc">IFSC</label><input id="b-ifsc" name="ifsc" className={inputCls} /></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className={labelCls} htmlFor="b-sf">Statement format</label>
                      <select id="b-sf" name="statement_format" className={inputCls}>{BANKS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></div>
                    <div><label className={labelCls} htmlFor="b-pf">Payment file for</label>
                      <select id="b-pf" name="pay_format" className={inputCls}>{[["generic", "Generic CSV"], ["hdfc", "HDFC"], ["icici", "ICICI"], ["sbi", "SBI"], ["axis", "Axis"], ["kotak", "Kotak"]].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className={labelCls} htmlFor="b-ob">Bank balance (opening)</label><input id="b-ob" name="opening_balance" inputMode="decimal" className={inputCls} placeholder="as on the date below" /></div>
                    <div><label className={labelCls} htmlFor="b-od">As on</label><input id="b-od" name="opening_date" type="date" max={todayIST()} className={inputCls} /></div>
                  </div>
                  <p className="text-[12.5px] text-cx-muted">The opening balance is what the bank showed just before the first statement line you will import. Leave it empty if the statement starts with a balance column.</p>
                  <div><Submit className={btnPrimary} pending="Adding">Add bank account</Submit></div>
                </ActionForm>
              )}
            </Section>
            {rows.some((r) => r.opening_balance == null) && (
              <Section title="Set an opening balance" desc="For accounts that have none yet.">
                <ActionForm action={setOpening} className="grid gap-3">
                  <div><label className={labelCls} htmlFor="o-id">Bank account</label>
                    <select id="o-id" name="id" className={inputCls}>{rows.filter((r) => r.opening_balance == null).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className={labelCls} htmlFor="o-b">Balance</label><input id="o-b" name="opening_balance" inputMode="decimal" className={inputCls} required /></div>
                    <div><label className={labelCls} htmlFor="o-d">As on</label><input id="o-d" name="opening_date" type="date" max={todayIST()} className={inputCls} required /></div>
                  </div>
                  <div><Submit className={btnPrimary}>Save</Submit></div>
                </ActionForm>
              </Section>
            )}
          </div>
        )}
      </div>
      <p className="mt-3 text-[12.5px] text-cx-faint">Opening balances shown: {rows.filter((r) => r.opening_balance != null).map((r) => `${r.label} ${amt(r.opening_balance)} on ${fmtDate(r.opening_date)}`).join("; ") || "none"}.</p>
    </div>
  );
}
