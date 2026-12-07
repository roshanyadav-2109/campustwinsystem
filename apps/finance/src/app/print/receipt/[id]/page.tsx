import { notFound } from "next/navigation";
import { feeCtx, inWords, MODE_LABEL } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { PrintButton } from "./print-button";

export const metadata = { title: "Fee receipt" };
export const dynamic = "force-dynamic";

// A numbered fee receipt, laid out for A4 or half a page. Opens right after collection; the person prints from the browser.
export default async function ReceiptPrint({ params }: { params: Promise<{ id: string }> }) {
  const { db, org, fs } = await feeCtx("read");
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw), l = loose(db);
  const { data: r } = await l.from("fee_receipt").select("id, number, receipt_date, amount, mode, reference, lender, loan_no, status, advance, counter, narration, cancel_reason, payer:payer!fee_receipt_org_id_payer_id_fkey(id, name, admission_no, class_key, section, guardian_name)").eq("org_id", org.id).eq("id", id).maybeSingle();
  if (!r) notFound();
  const [alloc, st, chq] = await Promise.all([
    l.from("fee_receipt_alloc").select("amount, reversed, line:fee_demand_line!fee_receipt_alloc_line_id_fkey(head:fee_head!fee_demand_line_org_id_head_id_fkey(name), demand:fee_demand!fee_demand_line_org_id_demand_id_fkey(label))").eq("receipt_id", id).eq("reversed", false),
    db.from("settings").select("legal_name, gstin").eq("org_id", org.id).maybeSingle(),
    l.from("fee_cheque").select("cheque_no, bank, cheque_date").eq("receipt_id", id).maybeSingle(),
  ]);
  const lines = (alloc.data ?? []) as { amount: number; line: { head: { name: string }; demand: { label: string } } }[];
  const p = r.payer as { id: number; name: string; admission_no: string; class_key: string | null; section: string | null; guardian_name: string | null };
  const title = fs?.receipt_title || "Fee receipt";
  return (
    <div className="mx-auto max-w-[720px] bg-white p-6 text-[14px] text-black print:p-0">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } } @page { margin: 12mm; }`}</style>
      <div className="no-print mb-4 flex items-center justify-between">
        <span className="flex flex-wrap items-center gap-4">
          <a href="/fees/collect" className="text-[13px] font-medium text-cx-link hover:underline">Collect the next fee</a>
          <a href={`/fees/payers/${p.id}`} className="text-[13px] text-cx-link hover:underline">Back to {p.name}</a>
        </span>
        <PrintButton />
      </div>
      <div className="border border-black p-5">
        <div className="text-center">
          <h1 className="text-[18px] font-semibold">{st.data?.legal_name || org.name}</h1>
          <p className="text-[15px] font-medium">{title}</p>
          {fs?.reg_text && <p className="text-[12px]">{fs.reg_text}</p>}
        </div>
        {r.status !== "posted" && <p className="mt-2 text-center text-[16px] font-bold uppercase">{r.status === "cancelled" ? "Cancelled" : "Cheque returned"}</p>}
        <div className="mt-4 flex justify-between text-[13px]"><span>Receipt no: <b>{r.number}</b></span><span>Date: <b>{fmtDate(r.receipt_date)}</b></span></div>
        <div className="mt-2 text-[13px]">
          <p>Received from: <b>{p.name}</b>{p.guardian_name ? `, guardian ${p.guardian_name}` : ""}</p>
          <p>Admission no: <b>{p.admission_no}</b>{p.class_key ? `, class ${p.class_key}${p.section ? " " + p.section : ""}` : ""}</p>
        </div>
        <table className="mt-3 w-full border-collapse text-[13px]">
          <thead><tr className="border-y border-black"><th className="py-1 text-left">Particulars</th><th className="py-1 text-right">Amount</th></tr></thead>
          <tbody>
            {lines.map((a, i) => <tr key={i}><td className="py-1">{a.line.head.name} <span className="text-[12px] text-neutral-600">({a.line.demand.label})</span></td><td className="py-1 text-right tabular-nums">{amt(a.amount)}</td></tr>)}
            {Number(r.advance) > 0 && <tr><td className="py-1">Advance (held against future dues)</td><td className="py-1 text-right tabular-nums">{amt(r.advance)}</td></tr>}
          </tbody>
          <tfoot><tr className="border-t border-black"><td className="py-1 font-semibold">Total received</td><td className="py-1 text-right font-semibold tabular-nums">{amt(r.amount)}</td></tr></tfoot>
        </table>
        <p className="mt-2 text-[13px]">{inWords(Number(r.amount))}</p>
        <p className="mt-1 text-[13px]">Mode: {MODE_LABEL[r.mode] ?? r.mode}{r.mode === "loan" && r.lender ? `, ${r.lender}, loan ${r.loan_no ?? r.reference}` : r.reference ? `, ref ${r.reference}` : ""}{chq.data ? `, cheque ${chq.data.cheque_no}${chq.data.bank ? " " + chq.data.bank : ""}${chq.data.cheque_date ? " dated " + fmtDate(chq.data.cheque_date) : ""} (subject to realisation)` : ""}</p>
        {r.cancel_reason && <p className="mt-1 text-[12px]">Cancelled: {r.cancel_reason}</p>}
        <div className="mt-8 flex justify-between text-[12px]"><span>{r.counter ? `Counter: ${r.counter}` : ""}</span><span>Authorised signatory</span></div>
        {fs?.receipt_footer && <p className="mt-3 border-t border-neutral-400 pt-2 text-[11.5px]">{fs.receipt_footer}</p>}
      </div>
    </div>
  );
}
