import { notFound } from "next/navigation";
import { feeCtx, inWords } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, fyOf, todayIST } from "@/lib/format";
import { PrintButton } from "../../receipt/[id]/print-button";

export const metadata = { title: "Tuition fee certificate" };
export const dynamic = "force-dynamic";

type Cert = {
  fy: string; from: string; to: string; issued_on: string; institution: string; campus: string | null;
  payer: { id: number; name: string; admission_no: string; class: string | null; section: string | null; guardian: string | null };
  paid: number; tuition: number; receipts: number; heads: { head: string; amount: number }[];
};

// The tuition fee certificate (income tax section 80C) for one payer and financial year: the tuition part of what was paid in the
// year, from the receipts' own allocations to tuition heads (0862 fin.fee_tuition_certificate).
export default async function TuitionCertificate({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fy?: string }> }) {
  const { db, org } = await feeCtx("read");
  const { id: raw } = await params;
  const sp = await searchParams;
  if (!/^\d+$/.test(raw)) notFound();
  const fy = /^\d{4}-\d{2}$/.test(sp.fy ?? "") ? sp.fy! : fyOf(todayIST()).label;
  const l = loose(db);
  const { data } = await l.rpc("fee_tuition_certificate", { p_org: org.id, p_payer: Number(raw), p_fy: fy });
  const c = data as Cert | null;
  if (!c) notFound();
  await l.rpc("audit_event", { p_org: org.id, p_kind: "export", p_action: "printed", p_entity: "tuition_certificate", p_entity_id: `${raw}:${fy}`, p_label: c.payer.name });
  const p = c.payer;
  return (
    <div className="mx-auto max-w-[720px] bg-white p-6 text-[14px] text-black print:p-0">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } } @page { margin: 16mm; }`}</style>
      <div className="no-print mb-4 flex items-center justify-between">
        <a href={`/fees/payers/${p.id}`} className="text-[13px] text-cx-link hover:underline">Back to {p.name}</a>
        <PrintButton />
      </div>
      <div className="border border-black p-6">
        <div className="text-center">
          <h1 className="text-[18px] font-semibold">{c.institution}</h1>
          {c.campus && c.campus !== c.institution && <p className="text-[13px]">{c.campus}</p>}
          <p className="mt-2 text-[15px] font-medium">Tuition fee certificate</p>
          <p className="text-[12.5px]">Financial year {c.fy} ({fmtDate(c.from)} to {fmtDate(c.to)})</p>
        </div>
        <p className="mt-5 leading-relaxed">
          This is to certify that <b>{p.name}</b>, admission number <b>{p.admission_no}</b>{p.class ? `, ${p.class}${p.section ? " " + p.section : ""}` : ""}
          {p.guardian ? `, ward of ${p.guardian},` : ""} paid tuition fees of <b>{amt(c.tuition)}</b> ({inWords(Number(c.tuition))}) to this institution during the
          financial year {c.fy}, out of total fees of {amt(c.paid)} paid in the year.
        </p>
        {c.heads.length > 0 && (
          <table className="mt-4 w-full border-collapse text-[13px]">
            <thead><tr className="border-y border-black"><th className="py-1 text-left">Tuition head</th><th className="py-1 text-right">Paid in the year</th></tr></thead>
            <tbody>{c.heads.map((h) => <tr key={h.head}><td className="py-1">{h.head}</td><td className="py-1 text-right tabular-nums">{amt(h.amount)}</td></tr>)}</tbody>
            <tfoot><tr className="border-t border-black"><td className="py-1 font-semibold">Tuition fees</td><td className="py-1 text-right font-semibold tabular-nums">{amt(c.tuition)}</td></tr></tfoot>
          </table>
        )}
        <p className="mt-4 text-[12.5px]">Tuition fees exclude development, transport, hostel, examination and other charges, deposits and late fees.</p>
        <div className="mt-10 flex justify-between text-[12.5px]"><span>Issued on {fmtDate(c.issued_on)}</span><span>Authorised signatory</span></div>
      </div>
    </div>
  );
}
