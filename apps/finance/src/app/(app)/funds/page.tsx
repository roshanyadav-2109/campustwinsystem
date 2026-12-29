import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, amt } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addFund, toggleFund } from "../ledger-actions";

export const metadata = { title: "Funds" };

type Fund = { id: number; code: string; name: string; kind: string; active: boolean; note: string | null };
const KIND: Record<string, string> = { general: "General", restricted: "Restricted or earmarked", fcra: "Foreign contribution (FCRA)", endowment: "Endowment" };

export default async function Funds() {
  const { db, org, isAdmin } = await requireBooks();
  const today = todayIST();
  const fy = fyOf(today);
  const l = loose(db);
  const [{ data }, { data: sums }, { data: accts }] = await Promise.all([
    l.from("fund").select("id, code, name, kind, active, note").eq("org_id", org.id).order("code").limit(200),
    l.rpc("rpt_fund_summary", { p_org: org.id, p_from: fy.start, p_to: today }),
    l.from("account").select("id, code, name, root_type, account_type, is_group").eq("org_id", org.id).eq("is_group", false).eq("active", true).order("code").limit(1000),
  ]);
  const funds = (data ?? []) as Fund[];
  const by = new Map<number, { opening: number; income: number; expense: number; closing: number }>(
    (sums ?? []).filter((s: { fund_id: number | null }) => s.fund_id).map((s: { fund_id: number; opening: string; income: string; expense: string; closing: string }) => [s.fund_id, { opening: Number(s.opening), income: Number(s.income), expense: Number(s.expense), closing: Number(s.closing) }]),
  );
  const accounts = (accts ?? []) as { id: number; code: string; name: string; root_type: string; account_type: string | null }[];

  return (
    <div>
      <PageHeader title="Money kept for a purpose" sub={`Restricted and earmarked money tracked on its own. Balances as of today, movement for ${fy.label}.`} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush>
          {funds.length ? (
            <Table head={[{ label: "Fund" }, { label: "At start", right: true }, { label: "Income", right: true }, { label: "Expense", right: true }, { label: "Balance", right: true }, { label: "" }]}>
              {funds.map((f) => {
                const b = by.get(f.id);
                return (
                  <tr key={f.id} className={f.active ? "" : "text-cx-faint"}>
                    <td className={td}><span className="text-cx-text">{f.name}</span> <span className="text-[12px] text-cx-faint">{f.code}</span><div className="text-[12px] text-cx-muted">{KIND[f.kind]}{f.note ? `. ${f.note}` : ""}</div></td>
                    <td className={`${td} text-right tabular-nums`}>{amt(b?.opening, true)}</td>
                    <td className={`${td} text-right tabular-nums`}>{amt(b?.income, true)}</td>
                    <td className={`${td} text-right tabular-nums`}>{amt(b?.expense, true)}</td>
                    <td className={`${td} text-right tabular-nums text-cx-text`}>{amt(b?.closing, true)}</td>
                    <td className={`${td} text-right`}>
                      {isAdmin && (
                        <ActionForm action={toggleFund}>
                          <input type="hidden" name="id" value={f.id} /><input type="hidden" name="active" value={f.active ? "0" : "1"} />
                          <Submit className={btnQuiet} pending="...">{f.active ? "Turn off" : "Turn on"}</Submit>
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                );
              })}
            </Table>
          ) : <Empty>No funds yet. Trusts and societies add one for each restricted grant, donation drive or foreign contribution.</Empty>}
        </Section>
        {isAdmin && (
          <Section title="Add a fund">
            <ActionForm action={addFund} reset className="space-y-3">
              <div className="grid grid-cols-[100px_minmax(0,1fr)] gap-3">
                <div><label htmlFor="code" className={labelCls}>Code</label><input id="code" name="code" required maxLength={20} className={`${inputCls} uppercase`} /></div>
                <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={120} className={inputCls} /></div>
              </div>
              <div>
                <label htmlFor="kind" className={labelCls}>Kind</label>
                <select required id="kind" name="kind" defaultValue="restricted" className={inputCls}>
                  {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="surplus_account_id" className={labelCls}>Equity account that holds its balance</label>
                <select id="surplus_account_id" name="surplus_account_id" defaultValue="" className={inputCls}>
                  <option value="">Use the general surplus account</option>
                  {accounts.filter((a) => a.root_type === "equity").map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="bank_account_id" className={labelCls}>Its own bank account (optional)</label>
                <select id="bank_account_id" name="bank_account_id" defaultValue="" className={inputCls}>
                  <option value="">None</option>
                  {accounts.filter((a) => a.account_type === "bank").map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
              <div><label htmlFor="note" className={labelCls}>Note (optional)</label><input id="note" name="note" maxLength={500} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Adding">Add fund</Submit>
            </ActionForm>
            <p className="mt-3 text-[12.5px] text-cx-muted">A restricted fund gets its own line on the trust-format balance sheet. Year close moves each fund&apos;s surplus into its own equity account.</p>
          </Section>
        )}
      </div>
    </div>
  );
}
