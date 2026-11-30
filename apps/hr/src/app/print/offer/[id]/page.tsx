import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PrintButton } from "@/components/people/print-button";

export const metadata = { title: "Offer letter" };
export const dynamic = "force-dynamic";

// An offer letter, laid out to print. Only HR can open it (row security on the offer table);
// each opening is written to the access log. "Print or save as PDF" uses the browser's own PDF.
export default async function OfferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const { db: sdb, org } = await getCtx();
  const db = loose(sdb);
  const { data: o } = await db.from("offer").select("id, number, issued_on, body").eq("org_id", org.id).eq("id", Number(id)).maybeSingle();
  if (!o) notFound();
  await db.rpc("log_view", { p_org: org.id, p_entity: "offer_letter", p_entity_id: String(o.id), p_label: o.number });

  return (
    <div className="min-h-dvh bg-white text-black">
      <div className="mx-auto flex max-w-[800px] items-center gap-3 px-6 pt-5 print:hidden">
        <PrintButton />
      </div>
      <article className="mx-auto max-w-[800px] px-6 py-8 print:px-0 print:py-0">
        <header className="mb-8 border-b border-black pb-3">
          <p className="text-[20px] font-semibold">{org.name}</p>
        </header>
        <div className="whitespace-pre-wrap font-serif text-[15px] leading-7">{o.body}</div>
        <footer className="mt-10 text-[11px] text-gray-500 print:fixed print:bottom-4">Offer {o.number}, {fmtDate(o.issued_on)}</footer>
      </article>
    </div>
  );
}
