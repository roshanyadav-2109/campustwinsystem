import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addPdc, pdcAct, runPdc } from "../depth-actions";

export const metadata = { title: "Cheques for a later date" };

type P = { id: number; kind: string; party: string; cheque_no: string; drawn_bank: string | null; bank: string; cheque_date: string; days_to_due: number; amount: string; status: string; voucher_id: number | null; voucher_number: string | null; voucher_status: string | null; bounce_reason: string | null };

export default async function Pdc() {
  const { db, org, canWrite } = await requireBooks();
  const today = todayIST();
  const l = loose(db);
  const [{ data }, { data: banks }, { data: parties }, { data: ar }, { data: ap }, { data: exp }, { data: st }] = await Promise.all([
    l.rpc("rpt_pdc", { p_org: org.id, p_as_on: today }),
    l.from("account").select("id, code, name").eq("org_id", org.id).eq("account_type", "bank").eq("is_group", false).eq("active", true).order("code"),
    l.from("party").select("id, name, kind").eq("org_id", org.id).order("name").limit(2000),
    l.rpc("rpt_ageing", { p_org: org.id, p_kind: "receivable", p_as_on: today }),
    l.rpc("rpt_ageing", { p_org: org.id, p_kind: "payable", p_as_on: today }),
    l.from("account").select("id, code, name").eq("org_id", org.id).eq("root_type", "expense").eq("is_group", false).eq("active", true).order("code").limit(300),
    l.from("settings").select("pdc_mode").eq("org_id", org.id).maybeSingle(),
  ]);
  const list = (data ?? []) as P[];
  const docs = [
    ...((ar ?? []) as { voucher_id: number; number: string; party: string; balance: string }[]).map((d) => ({ ...d, kind: "received" })),
    ...((ap ?? []) as { voucher_id: number; number: string; party: string; balance: string }[]).map((d) => ({ ...d, kind: "issued" })),
  ];
  const tone = (s: string) => (s === "bounced" ? "bad" : s === "matured" ? "ok" : "warn");
  const label: Record<string, string> = { pending: "Not yet due", matured: "Fallen due", bounced: "Bounced" };
  const dueNow = list.filter((p) => p.status === "pending" && p.days_to_due <= 0).length;

  return (
    <div>
      <PageHeader title="Cheques for a later date" sub={`A cheque is noted here and enters the books on its date, as a ${(st as { pdc_mode?: string } | null)?.pdc_mode === "post" ? "posted" : "draft"} receipt or payment (change this under Interest on overdue).`}>
        <Link href="/reports?r=pdc" className={btnGhost}>Report</Link>
        {canWrite && dueNow > 0 && <ActionForm action={runPdc}><Submit className={btnPrimary} pending="Running">Bring {dueNow} due now into the books</Submit></ActionForm>}
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush>
          {list.length ? (
            <Table head={[{ label: "Cheque" }, { label: "Person or company" }, { label: "Date" }, { label: "Amount", right: true }, { label: "Status" }, { label: "" }]}>
              {list.map((p) => (
                <tr key={p.id}>
                  <td className={td}><span className="text-cx-text">{p.cheque_no}</span><div className="text-[12px] text-cx-muted">{p.kind === "received" ? "Received" : "Issued"}, {p.bank}{p.drawn_bank ? `, ${p.drawn_bank}` : ""}</div></td>
                  <td className={td}>{p.party}</td>
                  <td className={td}>{fmtDate(p.cheque_date)}{p.status === "pending" && <div className="text-[12px] text-cx-muted">{p.days_to_due > 0 ? `in ${p.days_to_due} day${p.days_to_due > 1 ? "s" : ""}` : "due"}</div>}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(p.amount)}</td>
                  <td className={td}>
                    <Status tone={tone(p.status)}>{label[p.status]}</Status>
                    {p.voucher_id && <div className="text-[12px]"><Link href={`/v/${p.voucher_id}?back=/pdc`} className={linkCls}>{p.voucher_number ?? "Draft"}</Link>{p.voucher_status === "draft" ? " (draft)" : ""}</div>}
                    {p.bounce_reason && <div className="text-[12px] text-cx-muted">{p.bounce_reason}</div>}
                  </td>
                  <td className={`${td} text-right`}>
                    {canWrite && p.status === "pending" && (
                      <span className="inline-flex items-center gap-3">
                        {p.days_to_due <= 0 && <ActionForm action={pdcAct}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="act" value="mature" /><Submit className={btnQuiet} pending="...">Bring in now</Submit></ActionForm>}
                        <ActionForm action={pdcAct}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="act" value="cancel" /><Submit className={btnQuiet} pending="...">Cancel</Submit></ActionForm>
                      </span>
                    )}
                    {canWrite && p.status === "matured" && (
                      <ActionForm action={pdcAct} className="flex flex-wrap justify-end gap-1.5">
                        <input type="hidden" name="id" value={p.id} /><input type="hidden" name="act" value="bounce" />
                        <input name="reason" required maxLength={200} placeholder="Why it bounced" aria-label="Reason" className={`${inputCls} !w-36`} />
                        <input name="charge" placeholder="Bank charge" aria-label="Bank charge" className={`${inputCls} !w-24`} />
                        <select name="charge_account" aria-label="Charge account" defaultValue="" className={`${inputCls} !w-32`}><option value="">No charge entry</option>{((exp ?? []) as { id: number; code: string; name: string }[]).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
                        <Submit className={btnQuiet} pending="...">Bounced</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No post-dated cheques yet.</Empty>}
        </Section>
        {canWrite && (
          <Section title="Note a cheque">
            <ActionForm action={addPdc} reset className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div><label htmlFor="kind" className={labelCls}>Type</label><select required id="kind" name="kind" defaultValue="received" className={inputCls}><option value="received">Received from a customer</option><option value="issued">Issued to a supplier</option></select></div>
                <div><label htmlFor="cheque_date" className={labelCls}>Cheque date</label><input id="cheque_date" name="cheque_date" type="date" required className={inputCls} /></div>
              </div>
              <div><label htmlFor="party_id" className={labelCls}>Customer or supplier</label>
                <select id="party_id" name="party_id" required defaultValue="" className={inputCls}><option value="">Choose</option>{((parties ?? []) as { id: number; name: string }[]).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label htmlFor="cheque_no" className={labelCls}>Cheque number</label><input id="cheque_no" name="cheque_no" required maxLength={20} className={inputCls} /></div>
                <div><label htmlFor="amount" className={labelCls}>Amount</label><input id="amount" name="amount" required inputMode="decimal" className={inputCls} /></div>
              </div>
              <div><label htmlFor="bank_id" className={labelCls}>Our bank account</label>
                <select id="bank_id" name="bank_id" required defaultValue="" className={inputCls}><option value="">Choose</option>{((banks ?? []) as { id: number; code: string; name: string }[]).map((b) => <option key={b.id} value={b.id}>{b.code} {b.name}</option>)}</select></div>
              <div><label htmlFor="drawn_bank" className={labelCls}>Cheque drawn on (optional)</label><input id="drawn_bank" name="drawn_bank" maxLength={80} className={inputCls} /></div>
              <div><label htmlFor="against" className={labelCls}>Against (optional)</label>
                <select id="against" name="against" defaultValue="" className={inputCls}><option value="">Not matched to a document</option>{docs.map((d) => <option key={`${d.kind}${d.voucher_id}`} value={d.voucher_id}>{d.number}, {d.party}, {amt(d.balance)} ({d.kind === "received" ? "invoice" : "bill"})</option>)}</select></div>
              <div><label htmlFor="narration" className={labelCls}>Note (optional)</label><input id="narration" name="narration" maxLength={300} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Saving">Note the cheque</Submit>
            </ActionForm>
            <p className="mt-2 text-[12px] text-cx-faint">Nothing is in the books until the cheque date. A document matched here is cleared when the cheque is brought in, and opens again if the cheque bounces.</p>
          </Section>
        )}
      </div>
    </div>
  );
}
