import Link from "next/link";
import { bankCtx } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, inputCls, labelCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { TickTotals } from "@/components/select-all";
import { autoMatch, matchManual, unmatch, ignoreLine, lineVoucher } from "../actions";

export const metadata = { title: "Match statement" };
type Line = { id: number; txn_date: string; description: string; reference: string | null; debit: number; credit: number; status: string; note: string | null };
type Book = { gl_id: number; date: string; voucher_id: number; number: string | null; kind: string; reference: string | null; party: string | null; narration: string | null; debit: number; credit: number };

export default async function Page({ searchParams }: { searchParams: Promise<{ acct?: string; line?: string; from?: string; to?: string; show?: string }> }) {
  const ctx = await bankCtx("view");
  const sp = await searchParams;
  const l = loose(ctx.db);
  const { data: accts } = await l.from("bank_account").select("id, label").eq("org_id", ctx.org.id).eq("active", true).order("label");
  const list = (accts ?? []) as { id: number; label: string }[];
  if (!list.length) return <div><PageHeader title="Match statement" /><Empty>Add a bank account first.</Empty></div>;
  const pick = list.find((a) => String(a.id) === sp.acct) ?? list[0];
  const day = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  const from = day(sp.from), to = day(sp.to);
  const showIgnored = sp.show === "all";

  let lq = l.from("bank_statement_line").select("id, txn_date, description, reference, debit, credit, status, note").eq("bank_account_id", pick.id).in("status", showIgnored ? ["open", "ignored"] : ["open"]).order("txn_date").order("id").limit(120);
  if (from) lq = lq.gte("txn_date", from);
  if (to) lq = lq.lte("txn_date", to);
  const lineId = /^\d+$/.test(sp.line ?? "") ? Number(sp.line) : null;
  const [{ data: lines }, { data: book }, { data: recent }, { data: ledger }, { data: parties }, sug] = await Promise.all([
    lq,
    l.rpc("bank_open_book", { p_bank: pick.id, p_from: from, p_to: to, p_limit: 150 }),
    l.from("bank_statement_line").select("id, txn_date, description, debit, credit").eq("bank_account_id", pick.id).eq("status", "matched").order("id", { ascending: false }).limit(12),
    lineId && ctx.manage ? l.from("account").select("id, code, name").eq("org_id", ctx.org.id).eq("is_group", false).eq("active", true).order("code") : Promise.resolve({ data: [] }),
    lineId && ctx.manage ? l.from("party").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name").limit(400) : Promise.resolve({ data: [] }),
    lineId ? l.rpc("bank_suggest", { p_line: lineId, p_days: 45 }) : Promise.resolve({ data: [] }),
  ]);
  const ls = (lines ?? []) as Line[], bk = (book ?? []) as Book[];
  const recentIds = ((recent ?? []) as { id: number }[]).map((r) => r.id);
  const { data: grps } = recentIds.length ? await l.from("bank_match").select("line_id, grp, how").in("line_id", recentIds) : { data: [] };
  const grpOf = new Map(((grps ?? []) as { line_id: number; grp: string; how: string }[]).map((g) => [g.line_id, g]));
  const cur = ls.find((x) => x.id === lineId) ?? null;
  const q = (extra: Record<string, string>) => `/bank/match?${new URLSearchParams({ acct: String(pick.id), ...(from ? { from } : {}), ...(to ? { to } : {}), ...extra })}`;

  return (
    <div>
      <PageHeader title="Match statement" sub="A statement credit matches a book debit (money in); a statement debit matches a book credit (money out). Tick lines and entries that belong together.">
        {ctx.manage && (
          <ActionForm action={autoMatch} className="flex items-center gap-2">
            <input type="hidden" name="bank" value={pick.id} />
            <label className="sr-only" htmlFor="win">Days either side</label>
            <input id="win" name="window" defaultValue={5} inputMode="numeric" className={`${inputBase} w-16`} title="Days either side" />
            <Submit className={btnPrimary} pending="Matching">Auto-match</Submit>
          </ActionForm>
        )}
      </PageHeader>
      <nav className="mb-3 flex flex-wrap items-center gap-3 text-[13px]">
        {list.map((a) => <Link key={a.id} href={`/bank/match?acct=${a.id}`} className={a.id === pick.id ? "font-medium text-cx-text underline" : linkCls}>{a.label}</Link>)}
        <form className="ml-auto flex items-center gap-2"><input type="hidden" name="acct" value={pick.id} />
          <label className="sr-only" htmlFor="mf">From</label><input id="mf" name="from" type="date" defaultValue={from ?? ""} className={inputBase} />
          <label className="sr-only" htmlFor="mt">To</label><input id="mt" name="to" type="date" defaultValue={to ?? ""} className={inputBase} />
          <button className={btnGhost}>Show</button></form>
      </nav>

      {cur && (
        <div className="mb-4">
          <Section title={`Line of ${fmtDate(cur.txn_date)}: ${cur.credit > 0 ? "in" : "out"} ${amt(cur.credit || cur.debit)}`} desc={cur.description}
            right={<Link href={q({})} className={linkCls}>Close</Link>}>
            <h3 className="mb-2 text-[13px] font-medium text-cx-text">Suggested book entries</h3>
            {((sug.data ?? []) as { gl_id: number; date: string; number: string | null; party: string | null; narration: string | null; score: number }[]).length ? (
              <ul className="space-y-2">
                {((sug.data ?? []) as { gl_id: number; date: string; number: string | null; reference: string | null; party: string | null; narration: string | null; score: number }[]).map((s) => (
                  <li key={s.gl_id} className="flex flex-wrap items-center gap-3 text-[13.5px]">
                    <span>{fmtDate(s.date)} {s.number} {s.party ?? ""} {s.reference ? `(${s.reference})` : ""}</span>
                    {ctx.manage && <ActionForm action={matchManual} className="inline"><input type="hidden" name="bank" value={pick.id} /><input type="hidden" name="line" value={cur.id} /><input type="hidden" name="gl" value={s.gl_id} /><Submit className={btnGhost}>Match</Submit></ActionForm>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-[13.5px] text-cx-muted">No book entry of the same amount near this date.</p>}
            {ctx.manage && (
              <div className="mt-4 border-t border-cx-line pt-4">
                <h3 className="mb-2 text-[13px] font-medium text-cx-text">Or record it now (bank charges, interest, a transfer)</h3>
                <ActionForm action={lineVoucher} className="grid gap-3 md:grid-cols-4">
                  <input type="hidden" name="bank" value={pick.id} /><input type="hidden" name="line" value={cur.id} />
                  <div className="md:col-span-2"><label className={labelCls} htmlFor="lv-a">Ledger account</label>
                    <select id="lv-a" name="account" className={inputCls} required><option value="">Choose</option>{((ledger ?? []) as { id: number; code: string; name: string }[]).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
                  <div><label className={labelCls} htmlFor="lv-p">Party (optional)</label>
                    <select id="lv-p" name="party" className={inputCls}><option value="">None</option>{((parties ?? []) as { id: number; name: string }[]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
                  <div><label className={labelCls} htmlFor="lv-n">Narration</label><input id="lv-n" name="narr" className={inputCls} defaultValue={cur.description.slice(0, 100)} /></div>
                  <div className="md:col-span-4"><Submit className={btnPrimary} pending="Posting">Post journal and match</Submit></div>
                </ActionForm>
                <ActionForm action={ignoreLine} className="mt-3 flex items-center gap-2">
                  <input type="hidden" name="line" value={cur.id} />
                  <input name="note" placeholder="Why set it aside" className={`${inputBase} w-64`} /><Submit className={btnGhost}>Set aside</Submit>
                </ActionForm>
              </div>
            )}
          </Section>
        </div>
      )}

      <ActionForm action={matchManual} id="tick-match">
        <input type="hidden" name="bank" value={pick.id} />
        <div className="grid items-start gap-4 xl:grid-cols-2">
          <Section title={`Statement lines to match (${ls.length}${ls.length === 120 ? "+" : ""})`} flush right={<Link href={q(showIgnored ? {} : { show: "all" })} className={linkCls}>{showIgnored ? "Hide set aside" : "Show set aside"}</Link>}>
            {ls.length ? (
              <Table head={[{ label: "" }, { label: "Date" }, { label: "Description" }, { label: "Out", right: true }, { label: "In", right: true }]}>
                {ls.map((x) => (
                  <tr key={x.id} className={cur?.id === x.id ? "bg-cx-raised" : ""}>
                    <td className={td}>{ctx.manage && x.status === "open" && <input type="checkbox" name="line" value={x.id} data-amount={Number(x.credit) - Number(x.debit)} aria-label={`Select line ${x.id}`} />}</td>
                    <td className={`${td} whitespace-nowrap`}>{fmtDate(x.txn_date)}</td>
                    <td className={td}><Link href={q({ line: String(x.id) })} className={linkCls}>{x.description || "(no description)"}</Link>{x.reference ? <span className="text-cx-faint"> {x.reference}</span> : null}{x.status === "ignored" ? <span className="text-cx-faint"> (set aside)</span> : null}{x.note ? <span className="block text-[12px] text-cx-bad">{x.note}</span> : null}</td>
                    <td className={`${td} text-right tabular-nums`}>{x.debit ? amt(x.debit) : ""}</td><td className={`${td} text-right tabular-nums`}>{x.credit ? amt(x.credit) : ""}</td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>Every statement line is matched.</Empty>}
          </Section>
          <Section title={`Book entries not on the statement (${bk.length}${bk.length === 150 ? "+" : ""})`} flush>
            {bk.length ? (
              <Table head={[{ label: "" }, { label: "Date" }, { label: "Voucher" }, { label: "Out", right: true }, { label: "In", right: true }]}>
                {bk.map((x) => (
                  <tr key={x.gl_id}>
                    <td className={td}>{ctx.manage && <input type="checkbox" name="gl" value={x.gl_id} data-amount={Number(x.debit) - Number(x.credit)} aria-label={`Select entry ${x.gl_id}`} />}</td>
                    <td className={`${td} whitespace-nowrap`}>{fmtDate(x.date)}</td>
                    <td className={td}><Link href={`/v/${x.voucher_id}`} className={linkCls}>{x.number ?? x.kind}</Link> {x.party ?? ""}{x.reference ? <span className="text-cx-faint"> {x.reference}</span> : null}</td>
                    <td className={`${td} text-right tabular-nums`}>{x.credit ? amt(x.credit) : ""}</td><td className={`${td} text-right tabular-nums`}>{x.debit ? amt(x.debit) : ""}</td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>Every book entry of this bank account is matched.</Empty>}
          </Section>
        </div>
        {ctx.manage && (
          <div className="sticky bottom-0 z-10 mt-3 flex flex-wrap items-center gap-3 border-t border-cx-line bg-cx-card/95 py-2.5">
            <Submit className={btnPrimary} pending="Matching">Match the ticked items</Submit>
            <TickTotals form="tick-match" groups={[{ name: "line", label: "Statement ticked" }, { name: "gl", label: "Books ticked" }]} />
          </div>
        )}
      </ActionForm>

      {ctx.manage && ((recent ?? []) as { id: number }[]).length > 0 && (
        <div className="mt-4">
          <Section title="Recently matched" flush>
            <Table head={[{ label: "Date" }, { label: "Description" }, { label: "Out", right: true }, { label: "In", right: true }, { label: "" }]}>
              {((recent ?? []) as { id: number; txn_date: string; description: string; debit: number; credit: number }[]).map((x) => (
                <tr key={x.id}><td className={td}>{fmtDate(x.txn_date)}</td><td className={td}>{x.description}</td>
                  <td className={`${td} text-right tabular-nums`}>{x.debit ? amt(x.debit) : ""}</td><td className={`${td} text-right tabular-nums`}>{x.credit ? amt(x.credit) : ""}</td>
                  <td className={`${td} text-right`}>{grpOf.get(x.id) && (
                    <ActionForm action={unmatch} className="inline"><input type="hidden" name="bank" value={pick.id} /><input type="hidden" name="grp" value={grpOf.get(x.id)!.grp} /><button className="text-[13px] text-cx-muted underline hover:text-cx-bad">Undo</button></ActionForm>)}</td></tr>
              ))}
            </Table>
          </Section>
        </div>
      )}
    </div>
  );
}
