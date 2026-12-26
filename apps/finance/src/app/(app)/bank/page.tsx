import Link from "next/link";
import { bankCtx } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setOpening } from "./actions";
import { BankAccountForm, NameBankPrompt } from "@/components/bank-account-form";
import { GENERIC_BANK } from "@/lib/bank/names";

export const metadata = { title: "Bank accounts" };

type Acct = { id: number; account_id: number; label: string; bank_name: string | null; bank_account_no: string | null; ifsc: string | null; statement_format: string; pay_format: string; opening_balance: number | null; opening_date: string | null };
const mask = (s: string | null) => (s ? "XXXX" + s.slice(-4) : "");

export default async function Page() {
  const ctx = await bankCtx("view");
  const l = loose(ctx.db);
  const [{ data: accts }, { data: ledger }] = await Promise.all([
    l.from("bank_account").select("id, account_id, label, bank_name, bank_account_no, ifsc, statement_format, pay_format, opening_balance, opening_date").eq("org_id", ctx.org.id).order("label"),
    l.from("account").select("id, name, bank_last4").eq("org_id", ctx.org.id).eq("account_type", "bank").eq("is_group", false).eq("active", true).order("code"),
  ]);
  const rows = (accts ?? []) as Acct[];
  const open = await Promise.all(rows.map((r) => l.from("bank_statement_line").select("id", { count: "exact", head: true }).eq("bank_account_id", r.id).eq("status", "open")));
  const lastLine = await Promise.all(rows.map((r) => l.from("bank_statement_line").select("txn_date").eq("bank_account_id", r.id).order("txn_date", { ascending: false }).limit(1)));
  const books = (ledger ?? []) as { id: number; name: string; bank_last4: string | null }[];
  const used = new Set(rows.map((r) => r.account_id));
  const free = books.filter((a) => !used.has(a.id) && a.name !== GENERIC_BANK);
  const generic = books.find((a) => a.name === GENERIC_BANK);
  const bookOf = (id: number) => books.find((x) => x.id === id);
  return (
    <div>
      <PageHeader title="Bank accounts" />
      {ctx.manage && generic && <NameBankPrompt account={generic.id} />}
      {ctx.manage && (
        <details className="mb-4">
          <summary className={`${btnPrimary} cursor-pointer list-none`}>Add bank account</summary>
          <div className="mt-3 max-w-[560px]"><BankAccountForm id="add-bank" /></div>
        </details>
      )}
      <div className="space-y-4">
        <Section flush>
          {rows.length ? (
            <Table head={[{ label: "Account" }, { label: "Account no." }, { label: "IFSC" }, { label: "Statement up to" }, { label: "To match", right: true }, { label: "" }]}>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td className={td}><span className="font-medium text-cx-text">{bookOf(r.account_id)?.name ?? r.label}</span></td>
                  <td className={`${td} tabular-nums`}>{bookOf(r.account_id)?.bank_last4 ? `••${bookOf(r.account_id)!.bank_last4}` : mask(r.bank_account_no)}</td>
                  <td className={td}>{r.ifsc ?? ""}</td>
                  <td className={td}>{lastLine[i].data?.[0]?.txn_date ? fmtDate(lastLine[i].data[0].txn_date) : "No statement yet"}</td>
                  <td className={`${td} text-right tabular-nums`}>{open[i].count ?? 0}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    {ctx.manage && <Link href={`/bank/import?acct=${r.id}`} className={linkCls}>Import</Link>}{ctx.manage ? ", " : ""}
                    <Link href={`/bank/match?acct=${r.id}`} className={linkCls}>Match</Link>{" "}<Link href={`/bank/reconcile?acct=${r.id}`} className={linkCls}>Reconcile</Link>
                  </td>
                </tr>
              ))}
            </Table>
          ) : generic ? null : <Empty>No bank account yet.</Empty>}
        </Section>
        {ctx.manage && free.length > 0 && (
          <Section title="Not set up for statements" flush>
            {free.map((a) => (
              <details key={a.id} className="mb-2">
                <summary className={`${linkCls} cursor-pointer text-[13.5px]`}>{a.name}</summary>
                <div className="mt-3 max-w-[560px]"><BankAccountForm id={`free-${a.id}`} account={a.id} submit="Save" /></div>
              </details>
            ))}
          </Section>
        )}
        {ctx.manage && rows.some((r) => r.opening_balance == null) && (
          <div className="max-w-[560px]">
              <Section title="Set an opening balance">
                <ActionForm action={setOpening} className="grid gap-3">
                  <div><label className={labelCls} htmlFor="o-id">Bank account</label>
                    <select required id="o-id" name="id" className={inputCls}>{rows.filter((r) => r.opening_balance == null).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className={labelCls} htmlFor="o-b">Balance</label><input id="o-b" name="opening_balance" inputMode="decimal" className={inputCls} required /></div>
                    <div><label className={labelCls} htmlFor="o-d">As on</label><input id="o-d" name="opening_date" type="date" max={todayIST()} className={inputCls} required /></div>
                  </div>
                  <div><Submit className={btnPrimary}>Save</Submit></div>
                </ActionForm>
              </Section>
          </div>
        )}
      </div>
      <p className="mt-3 text-[12.5px] text-cx-faint">Opening balances shown: {rows.filter((r) => r.opening_balance != null).map((r) => `${r.label} ${amt(r.opening_balance)} on ${fmtDate(r.opening_date)}`).join("; ") || "none"}.</p>
    </div>
  );
}
