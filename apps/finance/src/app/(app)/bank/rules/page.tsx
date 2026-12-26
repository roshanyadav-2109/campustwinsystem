import Link from "next/link";
import { bankCtx } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addRule, deleteRule, applyRules } from "../actions";

export const metadata = { title: "Bank matching rules" };
type Rule = { id: number; name: string; bank_account_id: number | null; direction: string; contains: string; min_amount: number | null; max_amount: number | null; account_id: number; party_id: number | null; priority: number; auto_apply: boolean };

export default async function Page({ searchParams }: { searchParams: Promise<{ acct?: string }> }) {
  const ctx = await bankCtx("manage");
  const sp = await searchParams;
  const l = loose(ctx.db);
  const [{ data: rules }, { data: accts }, { data: ledger }, { data: parties }] = await Promise.all([
    l.from("bank_rule").select("*").eq("org_id", ctx.org.id).order("priority").order("id"),
    l.from("bank_account").select("id, label").eq("org_id", ctx.org.id).order("label"),
    l.from("account").select("id, code, name").eq("org_id", ctx.org.id).eq("is_group", false).eq("active", true).order("code"),
    l.from("party").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name").limit(400),
  ]);
  const rs = (rules ?? []) as Rule[], as = (accts ?? []) as { id: number; label: string }[], lg = (ledger ?? []) as { id: number; code: string; name: string }[];
  const pick = as.find((a) => String(a.id) === sp.acct) ?? as[0];
  const { data: prev } = pick ? await l.rpc("bank_rule_preview", { p_bank: pick.id, p_limit: 100 }) : { data: [] };
  const hits = (prev ?? []) as { line_id: number; txn_date: string; description: string; debit: number; credit: number; rule_name: string; account_id: number; auto_apply: boolean }[];
  const acctName = (id: number) => { const a = lg.find((x) => x.id === id); return a ? `${a.code} ${a.name}` : ""; };
  return (
    <div>
      <PageHeader title="Bank matching rules" sub="When a statement line contains certain words, post it to a ledger account (bank charges, interest, loan EMIs). The first rule that fits, by priority, is used." />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <Section flush>
            {rs.length ? (
              <Table head={[{ label: "Rule" }, { label: "When the line" }, { label: "Post to" }, { label: "" }, { label: "" }]}>
                {rs.map((r) => (
                  <tr key={r.id}>
                    <td className={td}>{r.name}<span className="block text-[12px] text-cx-faint">priority {r.priority}{r.bank_account_id ? `, ${as.find((a) => a.id === r.bank_account_id)?.label ?? ""}` : ", all accounts"}</span></td>
                    <td className={td}>{r.direction === "in" ? "is money in" : r.direction === "out" ? "is money out" : "any direction"}, contains <b>{r.contains}</b>{r.min_amount != null ? `, from ${amt(r.min_amount)}` : ""}{r.max_amount != null ? ` to ${amt(r.max_amount)}` : ""}</td>
                    <td className={td}>{acctName(r.account_id)}{r.party_id ? ` / ${(parties ?? []).find((p: { id: number }) => p.id === r.party_id)?.name ?? ""}` : ""}</td>
                    <td className={td}>{r.auto_apply ? "Without asking" : "Suggest only"}</td>
                    <td className={`${td} text-right`}><ActionForm action={deleteRule} className="inline"><input type="hidden" name="id" value={r.id} /><button className="text-[13px] text-cx-muted underline hover:text-cx-bad">Remove</button></ActionForm></td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>No rules yet.</Empty>}
          </Section>
          {pick && (
            <Section title="What the rules would do now" desc={pick.label} flush
              right={<ActionForm action={applyRules} className="flex gap-2"><input type="hidden" name="bank" value={pick.id} /><Submit className={btnPrimary} pending="Posting">Post the rules marked without asking</Submit></ActionForm>}>
              {as.length > 1 && <p className="px-5 pt-3 text-[13px]">{as.map((a) => <Link key={a.id} href={`/bank/rules?acct=${a.id}`} className={`mr-3 ${a.id === pick.id ? "font-medium underline" : linkCls}`}>{a.label}</Link>)}</p>}
              {hits.length ? (
                <Table head={[{ label: "Date" }, { label: "Line" }, { label: "Amount", right: true }, { label: "Rule" }, { label: "" }]}>
                  {hits.map((h) => (
                    <tr key={h.line_id}><td className={td}>{fmtDate(h.txn_date)}</td><td className={td}>{h.description}</td>
                      <td className={`${td} text-right tabular-nums`}>{h.debit ? `-${amt(h.debit)}` : amt(h.credit)}</td><td className={td}>{h.rule_name}{h.auto_apply ? "" : " (suggest only)"}</td>
                      <td className={`${td} text-right`}><Link href={`/bank/match?acct=${pick.id}&line=${h.line_id}`} className={linkCls}>Open</Link></td></tr>
                  ))}
                </Table>
              ) : <Empty>No open statement line fits a rule.</Empty>}
              <p className="px-5 pb-4 text-[12.5px] text-cx-muted">A journal made from a line posts at once and matches the line. If the books are locked or a journal needs approval, the line says so.</p>
            </Section>
          )}
        </div>
        <Section title="Add a rule">
          <ActionForm action={addRule} reset className="grid gap-3">
            <div><label className={labelCls} htmlFor="r-n">Name</label><input id="r-n" name="name" className={inputCls} placeholder="Bank charges" /></div>
            <div><label className={labelCls} htmlFor="r-c">Line contains</label><input id="r-c" name="contains" className={inputCls} placeholder="BANK CHARGES" required /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls} htmlFor="r-d">Direction</label><select required id="r-d" name="direction" className={inputCls}><option value="any">Any</option><option value="out">Money out</option><option value="in">Money in</option></select></div>
              <div><label className={labelCls} htmlFor="r-b">Bank account</label><select id="r-b" name="bank" className={inputCls}><option value="">All</option>{as.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls} htmlFor="r-mn">Amount from</label><input id="r-mn" name="min_amount" inputMode="decimal" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="r-mx">Amount up to</label><input id="r-mx" name="max_amount" inputMode="decimal" className={inputCls} /></div>
            </div>
            <div><label className={labelCls} htmlFor="r-a">Post to ledger account</label><select id="r-a" name="account_id" className={inputCls} required><option value="">Choose</option>{lg.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="r-p">Party (optional)</label><select id="r-p" name="party_id" className={inputCls}><option value="">None</option>{((parties ?? []) as { id: number; name: string }[]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div className="grid grid-cols-2 gap-3 items-end">
              <div><label className={labelCls} htmlFor="r-pr">Priority (lower first)</label><input id="r-pr" name="priority" defaultValue={100} inputMode="numeric" className={inputCls} /></div>
              <label className="flex items-center gap-2 pb-2 text-[13px]"><input type="checkbox" name="auto_apply" /> Post without asking</label>
            </div>
            <div><Submit className={btnPrimary} pending="Adding">Add rule</Submit> <Link href="/bank/match" className={btnGhost}>Back to matching</Link></div>
          </ActionForm>
        </Section>
      </div>
    </div>
  );
}
