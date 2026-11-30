import Link from "next/link";
import { bankCtx } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PrintButton } from "@/components/print-button";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost, linkCls } from "@/components/ui";

export const metadata = { title: "Bank reconciliation" };
type Brs = {
  as_on: string; book_balance: number; statement_balance: number; statement_from: string; statement_check: number; issued_not_cleared: number; deposits_not_credited: number;
  bank_credits_not_in_books: number; bank_debits_not_in_books: number; opening_gap: number; balance_by_books_adjusted: number; difference: number;
  book_items: number; bank_items: number; reconciled: boolean;
  book_list: { gl_id: number; date: string; voucher_id: number; number: string | null; reference: string | null; party: string | null; debit: number; credit: number }[];
  bank_list: { line_id: number; date: string; description: string; reference: string | null; debit: number; credit: number; status: string }[];
};

export default async function Page({ searchParams }: { searchParams: Promise<{ acct?: string; date?: string }> }) {
  const ctx = await bankCtx("view");
  const sp = await searchParams;
  const l = loose(ctx.db);
  const { data: accts } = await l.from("bank_account").select("id, label").eq("org_id", ctx.org.id).eq("active", true).order("label");
  const list = (accts ?? []) as { id: number; label: string }[];
  if (!list.length) return <div><PageHeader title="Bank reconciliation" /><Empty>Add a bank account first.</Empty></div>;
  const pick = list.find((a) => String(a.id) === sp.acct) ?? list[0];
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : todayIST();
  const { data, error } = await l.rpc("bank_brs", { p_bank: pick.id, p_date: date });
  const b = data as Brs | null;
  const row = (label: string, v: number, sign: "+" | "-" | "" = "") => (
    <tr><td className={td}>{label}</td><td className={`${td} text-right tabular-nums`}>{sign}{amt(v)}</td></tr>
  );
  return (
    <div>
      <PageHeader title="Bank reconciliation statement" sub={`${pick.label}, as on ${fmtDate(date)}`}>
        <form className="flex items-center gap-2"><input type="hidden" name="acct" value={pick.id} /><label className="sr-only" htmlFor="d">As on</label><input id="d" name="date" type="date" defaultValue={date} className={inputBase} /><button className={btnGhost}>Show</button></form>
        <Link href={`/api/bank/brs?acct=${pick.id}&date=${date}`} prefetch={false} className={btnGhost}>Download CSV</Link>
        <PrintButton />
      </PageHeader>
      {list.length > 1 && <p className="mb-3 text-[13px]">{list.map((a) => <Link key={a.id} href={`/bank/reconcile?acct=${a.id}&date=${date}`} className={`mr-3 ${a.id === pick.id ? "font-medium underline" : linkCls}`}>{a.label}</Link>)}</p>}
      {error || !b ? <Empty>{error?.message ?? "Nothing to show."}</Empty> : (
        <div className="space-y-4">
          <Section flush>
            <Table head={[{ label: "" }, { label: "Amount", right: true }]}>
              {row("Balance as per books", b.book_balance)}
              {row("Add: payments issued but not yet cleared by the bank", b.issued_not_cleared, "+")}
              {row("Less: deposits recorded but not yet credited by the bank", b.deposits_not_credited, "-")}
              {row("Add: credits in the bank statement not in the books", b.bank_credits_not_in_books, "+")}
              {row("Less: debits in the bank statement not in the books", b.bank_debits_not_in_books, "-")}
              {b.opening_gap !== 0 && row("Opening balance gap (bank's opening balance against the books' opening entry)", b.opening_gap, "+")}
              <tr className="font-medium text-cx-text"><td className={td}>Balance as per bank (worked out)</td><td className={`${td} text-right tabular-nums`}>{amt(b.balance_by_books_adjusted)}</td></tr>
              <tr className="font-medium text-cx-text"><td className={td}>Balance as per bank statement ({b.statement_from})</td><td className={`${td} text-right tabular-nums`}>{amt(b.statement_balance)}</td></tr>
              <tr className="font-medium text-cx-text"><td className={td}>Difference</td><td className={`${td} text-right tabular-nums ${b.difference === 0 ? "" : "text-cx-bad"}`}>{amt(b.difference)}</td></tr>
            </Table>
          </Section>
          <p className="text-[13.5px] text-cx-text-2">
            {b.reconciled ? "Fully reconciled: every book entry and statement line is matched and the difference is nil."
              : b.difference !== 0 ? "The difference is not nil: a statement line is missing, or the opening balance is wrong. Check the statement's running balance against the lines."
              : `Not fully matched yet: ${b.book_items} book entries and ${b.bank_items} statement lines are open.`}
            {b.statement_check !== 0 && ` The bank's own running balance differs from opening balance plus lines by ${amt(b.statement_check)}: some lines may be missing from the import.`}
          </p>
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <Section title={`In the books, not cleared by the bank (${b.book_items})`} flush>
              {b.book_list.length ? (
                <Table head={[{ label: "Date" }, { label: "Voucher" }, { label: "Payments", right: true }, { label: "Deposits", right: true }]}>
                  {b.book_list.map((x) => (<tr key={x.gl_id}><td className={td}>{fmtDate(x.date)}</td><td className={td}><Link href={`/v/${x.voucher_id}`} className={linkCls}>{x.number}</Link> {x.party ?? ""} {x.reference ?? ""}</td>
                    <td className={`${td} text-right tabular-nums`}>{x.credit ? amt(x.credit) : ""}</td><td className={`${td} text-right tabular-nums`}>{x.debit ? amt(x.debit) : ""}</td></tr>))}
                </Table>
              ) : <Empty>None.</Empty>}
            </Section>
            <Section title={`On the statement, not in the books (${b.bank_items})`} flush>
              {b.bank_list.length ? (
                <Table head={[{ label: "Date" }, { label: "Line" }, { label: "Debits", right: true }, { label: "Credits", right: true }]}>
                  {b.bank_list.map((x) => (<tr key={x.line_id}><td className={td}>{fmtDate(x.date)}</td><td className={td}><Link href={`/bank/match?acct=${pick.id}&line=${x.line_id}`} className={linkCls}>{x.description || "(no description)"}</Link> {x.reference ?? ""}</td>
                    <td className={`${td} text-right tabular-nums`}>{x.debit ? amt(x.debit) : ""}</td><td className={`${td} text-right tabular-nums`}>{x.credit ? amt(x.credit) : ""}</td></tr>))}
                </Table>
              ) : <Empty>None.</Empty>}
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}
