import { Who } from "@/components/who";
import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, inputBase, inputCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { chequeMove, chequeBounce, chequeMoveMany } from "../actions";
import { SelectAll } from "@/components/select-all";

export const metadata = { title: "Cheques received" };

type Row = { id: number; cheque_no: string; bank: string | null; cheque_date: string | null; status: string; deposited_on: string | null; cleared_on: string | null; bounced_on: string | null; bounce_reason: string | null;
  receipt: { id: number; number: string; amount: number; payer: { id: number; name: string; admission_no: string } } };

export default async function Cheques({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { db, org } = await feeCtx("setup");
  const sp = await searchParams;
  const status = ["received", "deposited", "cleared", "bounced"].includes(sp.s ?? "") ? sp.s! : "";
  const l = loose(db);
  let q = l.from("fee_cheque").select("id, cheque_no, bank, cheque_date, status, deposited_on, cleared_on, bounced_on, bounce_reason, receipt:fee_receipt!fee_cheque_org_id_receipt_id_fkey(id, number, amount, payer:payer!fee_receipt_org_id_payer_id_fkey(id, name, admission_no))").eq("org_id", org.id).order("id", { ascending: false }).limit(200);
  if (status) q = q.eq("status", status);
  const [{ data }, heads] = await Promise.all([q, l.from("fee_head").select("id, name").eq("org_id", org.id).eq("kind", "charge").eq("active", true)]);
  const rows = (data ?? []) as Row[];
  const today = todayIST();
  const open = rows.filter((r) => r.status === "received" || r.status === "deposited").length;
  return (
    <div>
      <PageHeader title="Cheques received">
        <form className="flex items-center gap-2">
          <label htmlFor="cs" className="sr-only">Status</label>
          <select id="cs" name="s" defaultValue={status} className={`${inputBase} w-auto`}><option value="">All</option><option value="received">Received</option><option value="deposited">Deposited</option><option value="cleared">Cleared</option><option value="bounced">Bounced</option></select>
          <button className={btnGhost}>Show</button>
        </form>
      </PageHeader>
      {open > 1 && (
        <ActionForm action={chequeMoveMany} id="bulk-cheque" className="mb-3 flex flex-wrap items-center gap-3">
          <SelectAll form="bulk-cheque" name="pick" />
          <input type="date" name="on" defaultValue={today} max={today} aria-label="On" className={`${inputBase} w-auto`} />
          <button name="status" value="deposited" className={btnGhost}>Mark ticked deposited</button>
          <button name="status" value="cleared" className={btnPrimary}>Mark ticked cleared</button>
        </ActionForm>
      )}
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Cheque" }, { label: "Student" }, { label: "Admission no", hide: true }, { label: "Receipt" }, { label: "Amount", right: true }, { label: "Status" }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}>{open > 1 && (r.status === "received" || r.status === "deposited") && <input type="checkbox" name="pick" value={r.id} form="bulk-cheque" aria-label={`Tick cheque ${r.cheque_no}`} className="mr-2 h-4 w-4 align-middle" />}{r.cheque_no}<div className="text-[12px] text-cx-muted">{r.bank}{r.cheque_date ? `, dated ${fmtDate(r.cheque_date)}` : ""}</div></td>
                <td className={td}><Who id={r.receipt.payer.id} name={r.receipt.payer.name} /></td><td className={tdHide}>{r.receipt.payer.admission_no}</td>
                <td className={td}><Link href={`/print/receipt/${r.receipt.id}`} className={linkCls}>{r.receipt.number}</Link></td>
                <td className={`${td} text-right tabular-nums`}>{amt(r.receipt.amount)}</td>
                <td className={td}>{r.status === "bounced" ? `Bounced ${fmtDate(r.bounced_on)}${r.bounce_reason ? `: ${r.bounce_reason}` : ""}` : r.status === "cleared" ? `Cleared ${fmtDate(r.cleared_on)}` : r.status === "deposited" ? `Deposited ${fmtDate(r.deposited_on)}` : "Received"}</td>
                <td className={td}>
                  {(r.status === "received" || r.status === "deposited") && (
                    <div className="flex flex-wrap items-center gap-2">
                      {r.status === "received" && <ActionForm action={chequeMove}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="deposited" /><input type="hidden" name="on" value={today} /><Submit className={btnGhost} pending="Saving">Deposited</Submit></ActionForm>}
                      <ActionForm action={chequeMove}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="cleared" /><input type="hidden" name="on" value={today} /><Submit className={btnGhost} pending="Saving">Cleared</Submit></ActionForm>
                      <details><summary className="cursor-pointer text-[13px] text-cx-muted hover:text-cx-bad">Bounced</summary>
                        <ActionForm action={chequeBounce} className="mt-2 grid gap-2">
                          <input type="hidden" name="id" value={r.id} />
                          <input name="reason" placeholder="Reason given by the bank" className={inputCls} required />
                          <input name="charge" inputMode="decimal" placeholder="Bounce charge (optional)" className={inputCls} />
                          <select name="head_id" aria-label="Head for the charge" className={inputCls}><option value="">Head for the charge</option>{((heads.data ?? []) as { id: number; name: string }[]).map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
                          <div><Submit className={btnPrimary} pending="Recording">Record bounce</Submit></div>
                        </ActionForm>
                      </details>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No cheques.</Empty>}
      </Section>
      <p className="mt-3 text-[12.5px] text-cx-faint">Marking a cheque bounced cancels its receipt (the number is kept) and puts the dues back.</p>
    </div>
  );
}
