import { Who } from "@/components/who";
import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { fmtDate, inr } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, tdHide, btnGhost, btnPrimary, btnDanger, inputCls, labelCls, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { approveProof, refuseProof } from "./actions";

export const metadata = { title: "Check payment proofs" };

const METHOD: Record<string, string> = { bank: "Bank transfer", upi: "UPI", cheque: "Cheque", cash_deposit: "Cash deposited in bank" };
type Proof = {
  id: number; student: string; admission_no: string; campus: string; amount: number; paid_on: string; method: string; reference: string; bank: string | null;
  status: "waiting" | "approved" | "refused"; reason: string | null; receipt_no: string | null; titles: string[]; can_decide: boolean; open_now: number | null;
};

export default async function PaymentProofs({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const ctx = await feeCtx("read");
  const done = (await searchParams).show === "checked";
  const { data, error } = await loose(ctx.db).rpc("proof_list", { p_org: ctx.org.id, p_waiting: !done });
  const rows = (error ? [] : (data ?? [])) as Proof[];
  const many = new Set(rows.map((r) => r.campus)).size > 1;
  const file = (r: Proof) => <a href={`/fees/proofs/${r.id}`} target="_blank" rel="noopener" className={linkCls}>View proof</a>;
  return (
    <>
      <PageHeader title="Check payment proofs">
        <Link href={done ? "/fees/proofs" : "/fees/proofs?show=checked"} className={btnGhost}>{done ? "Waiting" : "Checked"}</Link>
      </PageHeader>
      {!rows.length ? <Empty>{done ? "Nothing checked yet." : "No proof is waiting."}</Empty> : done ? (
        <Section flush>
          <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Amount" }, { label: "Paid on" }, { label: "Reference" }, { label: "Result" }, { label: "Proof" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}><Who id={r.admission_no} name={r.student} /></td><td className={tdHide}>{r.admission_no}</td>
                <td className={`${td} tabular-nums`}>{inr(r.amount)}</td>
                <td className={td}>{fmtDate(r.paid_on)}</td>
                <td className={td}>{r.reference}</td>
                <td className={td}>{r.status === "approved" ? <Status tone="ok">Receipt {r.receipt_no}</Status> : <><Status tone="bad">Refused</Status><span className="block max-w-64 text-[12px] text-cx-muted">{r.reason}</span></>}</td>
                <td className={td}>{file(r)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {rows.map((r) => (
            <Section key={r.id} title={<Who id={r.admission_no} name={r.student} size={40} />}>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13.5px] sm:grid-cols-3">
                {([["Admission no", r.admission_no], ["Amount", inr(r.amount)], ["Paid on", fmtDate(r.paid_on)], ["How", METHOD[r.method]], ["Reference", r.reference], ["Bank", r.bank],
                  ["For", r.titles.join(", ")], ["Still due on these", inr(r.open_now ?? 0)], ["Campus", many ? r.campus : null]] as [string, string | null][])
                  .filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-[12.5px] text-cx-muted">{k}</dt><dd className="text-cx-text">{v}</dd></div>)}
              </dl>
              <p className="mt-3 text-[13.5px]">{file(r)}</p>
              {ctx.caps.collect && !ctx.readOnly && (r.can_decide ? (
                <div className="mt-4 space-y-3">
                  <ActionForm action={approveProof} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <div><label htmlFor={`a${r.id}`} className={labelCls}>Amount on the proof *</label><input id={`a${r.id}`} name="amount" required inputMode="decimal" className={inputCls} /></div>
                    <Submit className={btnPrimary} pending="Recording">Approve and make receipt</Submit>
                  </ActionForm>
                  <ActionForm action={refuseProof} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <div className="min-w-56 flex-1"><label htmlFor={`r${r.id}`} className={labelCls}>Reason for refusing *</label><input id={`r${r.id}`} name="reason" required maxLength={300} className={inputCls} /></div>
                    <Submit className={btnDanger} pending="Refusing">Reject</Submit>
                  </ActionForm>
                </div>
              ) : <p className="mt-4 text-[13px] text-cx-muted">Only the accounts office of {r.campus} can approve this.</p>)}
            </Section>
          ))}
        </div>
      )}
    </>
  );
}
