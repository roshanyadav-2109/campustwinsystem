import { notFound } from "next/navigation";
import { requireBooks } from "@/lib/context";
import { inWords } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, stateName } from "@/lib/format";
import { PrintButton } from "../../receipt/[id]/print-button";

export const metadata = { title: "Print document" };
export const dynamic = "force-dynamic";

const TITLE: Record<string, string> = {
  sales_invoice: "Tax invoice", purchase_bill: "Purchase bill", receipt: "Receipt entry", payment: "Payment entry", credit_note: "Credit note", debit_note: "Debit note",
};
const hex = (c: unknown) => (typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c : "#111111");

// A printable layout for an invoice, bill, receipt, payment voucher or note, with the organisation's name, address, logo and colour.
export default async function PrintDoc({ params }: { params: Promise<{ id: string }> }) {
  const { db, org } = await requireBooks();
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw), l = loose(db);
  const { data: v } = await l.from("voucher").select("*, party:party!voucher_org_id_party_id_fkey(name, gstin, state_code, address, phone), cash:account!voucher_org_id_cash_account_id_fkey(name)").eq("org_id", org.id).eq("id", id).maybeSingle();
  if (!v || !TITLE[v.kind]) notFound();
  const [items, tax, vt, allocs, st] = await Promise.all([
    l.from("voucher_item").select("line_no, description, qty, rate, tax_rate, amount").eq("voucher_id", id).order("line_no"),
    l.from("voucher_item_tax").select("line_no, hsn_sac").eq("voucher_id", id),
    l.from("voucher_tax").select("place_of_supply, reverse_charge, irn").eq("voucher_id", id).maybeSingle(),
    l.from("allocation").select("amount, doc:voucher!allocation_org_id_against_id_fkey(number, date)").eq("voucher_id", id),
    l.from("settings").select("legal_name, gstin, state_code, brand_name, logo_data, colour, sub_address").eq("org_id", org.id).maybeSingle(),
  ]);
  const s = (st.data ?? {}) as { legal_name?: string; gstin?: string; state_code?: string; brand_name?: string; logo_data?: string; colour?: string; sub_address?: string };
  const hsn = new Map(((tax.data ?? []) as { line_no: number; hsn_sac: string | null }[]).map((t) => [t.line_no, t.hsn_sac]));
  const rows = (items.data ?? []) as { line_no: number; description: string; qty: number; rate: number; tax_rate: number; amount: number }[];
  const p = v.party as { name: string; gstin: string | null; state_code: string | null; address: string | null; phone: string | null } | null;
  const isDoc = v.kind !== "receipt" && v.kind !== "payment";
  const colour = hex(s.colour);
  const total = Number(isDoc ? v.total : v.amount);
  const half = Number(v.tax_total ?? 0) / 2;
  const logo = typeof s.logo_data === "string" && s.logo_data.startsWith("data:image/") ? s.logo_data : null;
  const supplier = v.kind === "purchase_bill" || v.kind === "payment";
  const draft = v.status === "draft", cancelled = v.status === "cancelled";

  return (
    <div className="mx-auto max-w-[780px] bg-white p-6 text-[13.5px] text-black print:p-0">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } } @page { margin: 12mm; }`}</style>
      <div className="no-print mb-4 flex items-center justify-between">
        <a href={`/v/${id}`} className="text-[13px] text-cx-link hover:underline">Back to the document</a>
        <PrintButton />
      </div>
      <div className="border p-6" style={{ borderColor: colour }}>
        <div className="flex items-start justify-between gap-4 border-b pb-3" style={{ borderColor: colour }}>
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo && <img src={logo} alt="" className="h-14 w-auto max-w-[120px] object-contain" />}
            <div>
              <h1 className="text-[18px] font-semibold" style={{ color: colour }}>{s.legal_name || s.brand_name || org.name}</h1>
              {s.sub_address && <p className="whitespace-pre-line text-[12px]">{s.sub_address}</p>}
              {s.gstin && <p className="text-[12px]">GSTIN: {s.gstin}{s.state_code ? `, ${stateName(s.state_code)}` : ""}</p>}
            </div>
          </div>
          <div className="text-right">
            <p className="text-[16px] font-semibold uppercase tracking-wide" style={{ color: colour }}>{TITLE[v.kind]}</p>
            <p>No: <b>{v.number ?? "Draft"}</b></p>
            <p>Date: <b>{fmtDate(v.date)}</b></p>
            {isDoc && v.due_date && <p>Due: {fmtDate(v.due_date)}</p>}
            {v.reference && <p>Ref: {v.reference}</p>}
          </div>
        </div>
        {(draft || cancelled) && <p className="mt-2 text-center text-[16px] font-bold uppercase">{cancelled ? "Cancelled" : "Draft, not yet in the books"}</p>}
        <div className="mt-3 grid grid-cols-2 gap-4 text-[13px]">
          <div>
            <p className="text-[11.5px] uppercase text-neutral-600">{supplier ? "From" : "To"}</p>
            <p className="font-medium">{p?.name ?? "Not named"}</p>
            {p?.address && <p className="whitespace-pre-line">{p.address}</p>}
            {p?.gstin && <p>GSTIN: {p.gstin}</p>}
            {p?.state_code && <p>State: {stateName(p.state_code)}</p>}
          </div>
          {vt.data && isDoc && (
            <div className="text-right">
              {vt.data.place_of_supply && <p>Place of supply: {stateName(vt.data.place_of_supply) || vt.data.place_of_supply}</p>}
              {vt.data.reverse_charge && <p>Tax payable on reverse charge</p>}
              {vt.data.irn && <p className="break-all text-[11px]">IRN: {vt.data.irn}</p>}
            </div>
          )}
        </div>

        {isDoc ? (
          <>
            <table className="mt-4 w-full border-collapse text-[13px]">
              <thead><tr className="border-y" style={{ borderColor: colour }}>
                <th className="py-1 text-left">#</th><th className="py-1 text-left">Description</th><th className="py-1 text-left">HSN/SAC</th>
                <th className="py-1 text-right">How many</th><th className="py-1 text-right">Rate</th><th className="py-1 text-right">Tax %</th><th className="py-1 text-right">Amount</th>
              </tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.line_no} className="border-b border-neutral-200">
                    <td className="py-1">{r.line_no}</td><td className="py-1">{r.description}</td><td className="py-1">{hsn.get(r.line_no) ?? ""}</td>
                    <td className="py-1 text-right tabular-nums">{Number(r.qty)}</td><td className="py-1 text-right tabular-nums">{amt(r.rate)}</td>
                    <td className="py-1 text-right tabular-nums">{Number(r.tax_rate)}</td><td className="py-1 text-right tabular-nums">{amt(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 ml-auto w-[260px] text-[13px]">
              <div className="flex justify-between"><span>Taxable value</span><span className="tabular-nums">{amt(v.subtotal)}</span></div>
              {Number(v.tax_total) > 0 && (v.interstate
                ? <div className="flex justify-between"><span>IGST</span><span className="tabular-nums">{amt(v.tax_total)}</span></div>
                : <><div className="flex justify-between"><span>CGST</span><span className="tabular-nums">{amt(half)}</span></div><div className="flex justify-between"><span>SGST</span><span className="tabular-nums">{amt(half)}</span></div></>)}
              <div className="mt-1 flex justify-between border-t pt-1 text-[15px] font-semibold" style={{ borderColor: colour }}><span>Total</span><span className="tabular-nums">{amt(v.total)}</span></div>
            </div>
          </>
        ) : (
          <div className="mt-4 text-[13.5px]">
            <p>{v.kind === "receipt" ? "Received from" : "Paid to"} <b>{p?.name ?? "the party"}</b> the sum of <b>{amt(v.amount)}</b>{v.cash?.name ? ` through ${v.cash.name}` : ""}{v.reference ? `, reference ${v.reference}` : ""}.</p>
            {(allocs.data ?? []).length > 0 && (
              <table className="mt-3 w-full border-collapse text-[13px]">
                <thead><tr className="border-y" style={{ borderColor: colour }}><th className="py-1 text-left">Against</th><th className="py-1 text-right">Amount</th></tr></thead>
                <tbody>{((allocs.data ?? []) as { amount: number; doc: { number: string | null; date: string } | null }[]).map((a, i) => <tr key={i}><td className="py-1">{a.doc?.number ?? "Document"} {a.doc ? `dated ${fmtDate(a.doc.date)}` : ""}</td><td className="py-1 text-right tabular-nums">{amt(a.amount)}</td></tr>)}</tbody>
              </table>
            )}
          </div>
        )}
        <p className="mt-3 text-[13px]">{inWords(total)}</p>
        {v.narration && <p className="mt-1 text-[12px] text-neutral-700">Note: {v.narration}</p>}
        <div className="mt-10 flex justify-between text-[12px]">
          <span>{supplier ? "Received by" : "Prepared by"}</span><span>For {s.legal_name || s.brand_name || org.name}, authorised signatory</span>
        </div>
      </div>
      <p className="no-print mt-2 text-[11.5px] text-neutral-500">An invoice printed here is not an e-invoice unless it carries an IRN.</p>
    </div>
  );
}
