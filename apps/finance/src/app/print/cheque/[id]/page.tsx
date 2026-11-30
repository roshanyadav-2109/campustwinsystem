import { notFound } from "next/navigation";
import { bankCtx } from "@/lib/bank/ctx";
import { inWords } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { PrintButton } from "../../receipt/[id]/print-button";

export const metadata = { title: "Print cheque" };
export const dynamic = "force-dynamic";

const dmy = (d: string) => d.slice(8, 10) + d.slice(5, 7) + d.slice(0, 4);
const num = (v: string | undefined, d: number) => { const n = Number(v); return Number.isFinite(n) && Math.abs(n) <= 30 ? n : d; };

// A cheque laid out on a standard 202 x 92 mm leaf (the common CTS-2010 size), with the date in boxes, payee, amount in words and figures.
// ?x= and ?y= nudge everything in millimetres so it lines up with your printer; ?plain=1 prints the words in a block with no date boxes.
export default async function ChequePrint({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ x?: string; y?: string; proof?: string }> }) {
  const { db, org } = await bankCtx("manage");
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const sp = await searchParams;
  const { data: c } = await loose(db).from("cheque_print").select("id, bank_account_id, cheque_no, payee, amount, cheque_date, ac_payee, status").eq("org_id", org.id).eq("id", Number(raw)).maybeSingle();
  if (!c) notFound();
  const { data: bank } = await loose(db).from("bank_account").select("label, bank_name").eq("org_id", org.id).eq("id", c.bank_account_id).maybeSingle();
  const dx = num(sp.x, 0), dy = num(sp.y, 0), proof = sp.proof === "1";
  const words = inWords(Number(c.amount)).replace(/^Rupees /, "");
  const fig = Number(c.amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const at = (left: number, top: number, extra = ""): React.CSSProperties & { [k: string]: string | number } => ({ position: "absolute", left: `${left + dx}mm`, top: `${top + dy}mm`, ...(extra ? { width: extra } : {}) });
  return (
    <div className="mx-auto max-w-[820px] bg-white p-4 text-black print:p-0">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } .leaf { border: 0 !important; } } @page { size: 202mm 92mm; margin: 0; }`}</style>
      <div className="no-print mb-3 flex items-center justify-between text-[13px]">
        <a href="/bank/cheques" className="text-cx-link hover:underline">Back to cheques</a>
        <span className="flex items-center gap-3">
          <a className="text-cx-link hover:underline" href={`/print/cheque/${c.id}?proof=${proof ? 0 : 1}&x=${dx}&y=${dy}`}>{proof ? "Hide" : "Show"} the outline</a>
          <PrintButton />
        </span>
      </div>
      {c.status === "void" && <p className="no-print mb-2 text-[13px] font-semibold text-red-700">This cheque is marked void. Do not print it.</p>}
      <p className="no-print mb-2 text-[12px] text-neutral-600">Load the blank cheque leaf, set the page size to 202 x 92 mm with no margins and scale 100%. Add ?x=2&amp;y=-1 to the address to shift the print by millimetres. Print on plain paper first and hold it up to a cheque.</p>
      <div className="leaf relative border border-neutral-400" style={{ width: "202mm", height: "92mm", fontSize: "11pt", fontFamily: "Arial, sans-serif" }}>
        {proof && <div style={{ position: "absolute", inset: 0, backgroundImage: "linear-gradient(#ddd 1px, transparent 1px)", backgroundSize: "100% 10mm" }} />}
        {c.ac_payee && <div style={{ ...at(8, 8), transform: "rotate(-18deg)", borderTop: "1.5px solid #000", borderBottom: "1.5px solid #000", padding: "0 6px", fontWeight: 700, fontSize: "9pt", letterSpacing: "0.5px" }}>A/C PAYEE ONLY</div>}
        <div style={{ ...at(148, 8), letterSpacing: "5.6mm", fontSize: "12pt", fontFamily: "monospace" }}>{dmy(c.cheque_date)}</div>
        <div style={at(22, 25, "150mm")}>{c.payee}</div>
        <div style={{ ...at(30, 35, "140mm"), lineHeight: 1.7 }}>{words}</div>
        <div style={{ ...at(150, 47), fontWeight: 600 }}>{fig}</div>
        <div style={{ ...at(150, 72, "50mm"), fontSize: "8pt", textAlign: "center" }}>For {org.name}</div>
      </div>
      <p className="no-print mt-3 text-[12px] text-neutral-600">Cheque {c.cheque_no}, {bank?.label}{bank?.bank_name ? ` (${bank.bank_name})` : ""}. Printing here does not move any money; the payment is recorded in Payments.</p>
    </div>
  );
}
