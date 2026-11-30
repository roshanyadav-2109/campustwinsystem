import { feeCtx, MODE_LABEL } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, inr, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, inputCls, labelCls, btnGhost, btnPrimary, btnQuiet, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { closeDay, reopenDay } from "../actions";

export const metadata = { title: "Day close" };

export default async function DayClose({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const { db, org, caps, userId } = await feeCtx("collect");
  const sp = await searchParams;
  const today = todayIST();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? "") && sp.day! <= today ? sp.day! : today;
  const l = loose(db);
  const [sum, mine, all] = await Promise.all([
    l.rpc("fee_day_summary", { p_org: org.id, p_day: day }),
    l.from("fee_day_close").select("id, status, system_cash, system_other, counted_cash, difference, note, receipts").eq("org_id", org.id).eq("cashier_id", userId).eq("day", day).maybeSingle(),
    caps.all || caps.approve ? l.from("fee_day_close").select("id, cashier_id, day, system_cash, counted_cash, difference, status, note").eq("org_id", org.id).order("day", { ascending: false }).limit(60) : Promise.resolve({ data: [] }),
  ]);
  const modes = (sum.data ?? []) as { mode: string; receipts: number; amount: number }[];
  const cash = modes.filter((m) => m.mode === "cash").reduce((s, m) => s + Number(m.amount), 0);
  const other = modes.filter((m) => m.mode !== "cash").reduce((s, m) => s + Number(m.amount), 0);
  const closed = mine.data && mine.data.status === "closed";
  return (
    <div>
      <PageHeader title="Day close" sub="Count the cash in your drawer against what the receipts say">
        <form className="flex items-center gap-2"><input type="date" name="day" defaultValue={day} max={today} aria-label="Day" className={`${inputBase} w-auto`} /><button className={btnGhost}>Show</button></form>
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label={`Cash receipts, ${fmtDate(day)}`} value={inr(cash)} />
        <Kpi label="Cheque, UPI, bank and card" value={inr(other)} sub="Not counted in the drawer" />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Your receipts by mode" flush>
          {modes.length ? (
            <Table head={[{ label: "Mode" }, { label: "Receipts", right: true }, { label: "Amount", right: true }]}>
              {modes.map((m) => <tr key={m.mode}><td className={td}>{MODE_LABEL[m.mode]}</td><td className={`${td} text-right tabular-nums`}>{m.receipts}</td><td className={`${td} text-right tabular-nums`}>{amt(m.amount)}</td></tr>)}
            </Table>
          ) : <Empty>No receipts by you on this day.</Empty>}
        </Section>
        <Section title={closed ? "Closed" : "Close the day"}>
          {closed ? (
            <p className="text-[13.5px] text-cx-text-2">Counted {inr(mine.data.counted_cash)} against {inr(mine.data.system_cash)}: {Number(mine.data.difference) === 0 ? "no difference" : `difference ${inr(mine.data.difference)}`}. Receipts for this day can no longer be added by you; ask a finance head to reopen it if needed.</p>
          ) : (
            <ActionForm action={closeDay} className="grid gap-3">
              <input type="hidden" name="day" value={day} />
              <div><label className={labelCls} htmlFor="d-count">Cash counted</label><input id="d-count" name="counted" inputMode="decimal" className={inputCls} defaultValue={cash.toFixed(2)} required /></div>
              <div><label className={labelCls} htmlFor="d-note">Note (if it does not match)</label><input id="d-note" name="note" className={inputCls} /></div>
              <div><Submit className={btnPrimary} pending="Closing">Close the day</Submit></div>
            </ActionForm>
          )}
        </Section>
      </div>
      {((all.data ?? []) as unknown[]).length > 0 && (
        <div className="mt-4">
          <Section title="Recent day closes" flush>
            <Table head={[{ label: "Day" }, { label: "Cashier" }, { label: "System cash", right: true }, { label: "Counted", right: true }, { label: "Difference", right: true }, { label: "" }]}>
              {(all.data as { id: number; cashier_id: string; day: string; system_cash: number; counted_cash: number; difference: number; status: string }[]).map((c) => (
                <tr key={c.id}><td className={td}>{fmtDate(c.day)}</td><td className={td}>{c.cashier_id === userId ? "You" : c.cashier_id.slice(0, 8)}</td><td className={`${td} text-right tabular-nums`}>{amt(c.system_cash)}</td><td className={`${td} text-right tabular-nums`}>{amt(c.counted_cash)}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(c.difference, true)}</td>
                  <td className={`${td} text-right`}>{c.status === "closed" && caps.approve ? (
                    <details><summary className={`${btnQuiet} cursor-pointer`}>Reopen</summary>
                      <ActionForm action={reopenDay} className="mt-2 flex gap-2"><input type="hidden" name="id" value={c.id} /><input name="reason" placeholder="Why" className={`${inputCls} w-40`} required /><Submit className={btnGhost} pending="Reopening">Reopen</Submit></ActionForm>
                    </details>) : c.status === "reopened" ? "Reopened" : ""}</td></tr>
              ))}
            </Table>
          </Section>
        </div>
      )}
    </div>
  );
}
