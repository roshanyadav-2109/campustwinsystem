import { notFound } from "next/navigation";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { PrintButton } from "../../receipt/[id]/print-button";

export const metadata = { title: "Fee letter" };
export const dynamic = "force-dynamic";

// The content is CampusTwin's FeeLetterContent shape (0863 fin._fee_letter_content), so the same letter prints in both products.
type Content = {
  student: { name: string; admissionNo: string; dob: string | null; classLabel: string }; parents: string[];
  year: { name: string; start: string; end: string }; heads: { name: string; amount: number; tuition: boolean }[];
  extras?: { label: string; amount: number }[]; transport: { label: string; amount: number } | null; concessions: { name: string; amount: number }[];
  total: number; paid: number; balance: number; instalments: { name: string; dueDate: string; amount: number }[];
  institution?: string; campus?: string | null; letterNo?: string; issuedOn?: string;
};
type Req = { id: number; payer_id: number; purpose: string; addressed_to: string | null; status: string; letter_no: string | null; content: Content | null };
const PURPOSE: Record<string, string> = {
  education_loan: "for an education loan", visa: "for a visa or passport application", scholarship: "for a scholarship application",
  employer: "for reimbursement by the employer", other: "on request",
};

// One fee letter: the frozen content once issued, else a preview worked out now (marked as such).
export default async function FeeLetter({ params }: { params: Promise<{ id: string }> }) {
  const { db, org } = await feeCtx("all");
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const l = loose(db);
  const { data: r } = await l.from("fee_letter_request").select("id, payer_id, purpose, addressed_to, status, letter_no, content").eq("org_id", org.id).eq("id", Number(raw)).maybeSingle();
  const req = r as Req | null;
  if (!req) notFound();
  let c = req.content, error: string | null = null;
  if (!c) {
    const { data, error: e } = await l.rpc("fee_letter_preview", { p_org: org.id, p_id: req.id });
    c = (data ?? null) as Content | null;
    error = e?.message ?? null;
  }
  if (!c) {
    return <div className="mx-auto max-w-[720px] p-6 text-[14px]"><a href="/fees/letters" className="text-[13px] text-cx-link hover:underline">Back to fee letters</a><p className="mt-4">{error ?? "This letter cannot be worked out."}</p></div>;
  }
  if (req.status === "issued") await l.rpc("audit_event", { p_org: org.id, p_kind: "export", p_action: "printed", p_entity: "fee_letter", p_entity_id: String(req.id), p_label: req.letter_no ?? "" });
  const extras = c.extras ?? (c.transport ? [c.transport] : []);
  return (
    <div className="mx-auto max-w-[760px] bg-white p-6 text-[14px] text-black print:p-0">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } } @page { margin: 16mm; }`}</style>
      <div className="no-print mb-4 flex items-center justify-between">
        <a href="/fees/letters" className="text-[13px] text-cx-link hover:underline">Back to fee letters</a>
        <PrintButton />
      </div>
      {req.status !== "issued" && <p className="no-print mb-3 rounded-md border border-cx-line p-3 text-[13px]">Preview: worked out from today&apos;s fee setup. Issuing gives it a number and keeps it as it is.</p>}
      <div className="border border-black p-6">
        <div className="text-center">
          <h1 className="text-[18px] font-semibold">{c.institution}</h1>
          {c.campus && c.campus !== c.institution && <p className="text-[13px]">{c.campus}</p>}
        </div>
        <div className="mt-4 flex justify-between text-[12.5px]"><span>{c.letterNo ? `Letter no. ${c.letterNo}` : "Letter no. (on issue)"}</span><span>{c.issuedOn ? fmtDate(c.issuedOn) : ""}</span></div>
        {req.addressed_to && <p className="mt-4">To<br />{req.addressed_to}</p>}
        <p className="mt-4 font-medium">Fee details {PURPOSE[req.purpose] ?? ""}</p>
        <p className="mt-3 leading-relaxed">
          This is to certify that <b>{c.student.name}</b>, admission number <b>{c.student.admissionNo}</b>{c.student.dob ? `, born ${fmtDate(c.student.dob)}` : ""}
          {c.parents.length ? `, ward of ${c.parents.join(", ")}` : ""}, is a student of {c.student.classLabel || "this institution"} for the year {c.year.name}
          ({fmtDate(c.year.start)} to {fmtDate(c.year.end)}). The fees for the year are as follows.
        </p>
        <table className="mt-4 w-full border-collapse text-[13px]">
          <thead><tr className="border-y border-black"><th className="py-1 text-left">Type of fee</th><th className="py-1 text-right">For the year</th></tr></thead>
          <tbody>
            {c.heads.map((h) => <tr key={h.name}><td className="py-1">{h.name}</td><td className="py-1 text-right tabular-nums">{amt(h.amount)}</td></tr>)}
            {extras.map((e) => <tr key={e.label}><td className="py-1">{e.label}</td><td className="py-1 text-right tabular-nums">{amt(e.amount)}</td></tr>)}
            {c.concessions.map((x) => <tr key={x.name}><td className="py-1">Less: {x.name}</td><td className="py-1 text-right tabular-nums">-{amt(x.amount)}</td></tr>)}
          </tbody>
          <tfoot>
            <tr className="border-t border-black"><td className="py-1 font-semibold">Total for the year</td><td className="py-1 text-right font-semibold tabular-nums">{amt(c.total)}</td></tr>
            <tr><td className="py-1">Paid so far</td><td className="py-1 text-right tabular-nums">{amt(c.paid)}</td></tr>
            <tr><td className="py-1">Still to pay</td><td className="py-1 text-right tabular-nums">{amt(c.balance)}</td></tr>
          </tfoot>
        </table>
        {c.instalments.length > 0 && (
          <table className="mt-4 w-full border-collapse text-[13px]">
            <thead><tr className="border-y border-black"><th className="py-1 text-left">Instalment</th><th className="py-1 text-left">Due</th><th className="py-1 text-right">Amount</th></tr></thead>
            <tbody>{c.instalments.map((i) => <tr key={i.name + i.dueDate}><td className="py-1">{i.name}</td><td className="py-1">{fmtDate(i.dueDate)}</td><td className="py-1 text-right tabular-nums">{amt(i.amount)}</td></tr>)}</tbody>
          </table>
        )}
        <p className="mt-4 text-[12.5px]">Fees are paid to the institution. This letter is issued at the request of the student or parent.</p>
        <div className="mt-10 flex justify-end text-[12.5px]"><span>Authorised signatory</span></div>
      </div>
    </div>
  );
}
