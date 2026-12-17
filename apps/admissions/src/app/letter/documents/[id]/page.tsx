import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { logAccess } from "@/lib/access";
import { fmtWhen } from "@/lib/format";
import { PrintButton } from "@/components/print-button";
import type { HandoverRow } from "@/lib/offers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Documents received", robots: { index: false } };

// Receipt for original documents handed in to the office, and those given back. Outside the app shell: printable.
export default async function DocumentsReceipt({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const { data: a } = await db.from("application").select("id, app_no, full_name").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  if (!a) notFound();
  const [{ data }, { data: s }] = await Promise.all([
    db.from("handover").select("id, item, action, note, by_name, at").eq("application_id", a.id).order("at"),
    db.from("settings").select("display_name, brand_name, address").eq("org_id", ctx.org.id).maybeSingle(),
  ]);
  await logAccess(ctx, "print", `application:${a.id}`, `documents receipt ${a.app_no}`);
  const rows = (data ?? []) as HandoverRow[];
  // What the office holds now: received and not yet returned.
  const held = rows.filter((r) => r.action === "received" && !rows.some((x) => x.action === "returned" && x.item === r.item && x.at > r.at));
  return (
    <div className="min-h-dvh bg-neutral-100 px-4 py-6 print:bg-white print:p-0">
      <style>{"@media print { .no-print { display: none !important; } .sheet { border: 0 !important; margin: 0 !important; max-width: none !important; } } @page { margin: 18mm; }"}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[780px] items-center justify-between gap-3">
        <a href={`/applications/${a.id}`} className="text-[13px] font-medium text-cx-link hover:underline">Back to the application</a>
        <PrintButton />
      </div>
      <article className="sheet mx-auto max-w-[780px] border border-neutral-300 bg-white px-12 py-12 text-[14px] leading-6 text-neutral-900">
        <header className="border-b border-neutral-300 pb-4 text-center">
          <h1 className="text-[22px] font-semibold">{s?.brand_name || s?.display_name || ctx.org.name}</h1>
          {s?.address && <p className="mt-1 whitespace-pre-line text-[13px] text-neutral-600">{s.address}</p>}
        </header>
        <h2 className="mt-6 text-[16px] font-semibold">Original documents received</h2>
        <p className="mt-2">Applicant: <strong>{a.full_name ?? "Applicant"}</strong> · Application {a.app_no}</p>
        <table className="mt-4 w-full text-left text-[13.5px]">
          <thead><tr className="border-b border-neutral-300"><th className="py-2 pr-3 font-medium">Document</th><th className="py-2 pr-3 font-medium">Handed in or returned</th><th className="py-2 pr-3 font-medium">When</th><th className="py-2 font-medium">Taken by</th></tr></thead>
          <tbody className="divide-y divide-neutral-200">
            {rows.map((r) => (
              <tr key={r.id}><td className="py-2 pr-3">{r.item}{r.note ? <span className="block text-[12.5px] text-neutral-600">{r.note}</span> : null}</td><td className="py-2 pr-3">{r.action === "received" ? "Received by the office" : "Returned to the applicant"}</td><td className="py-2 pr-3">{fmtWhen(r.at)}</td><td className="py-2">{r.by_name ?? ""}</td></tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="mt-3 text-neutral-600">No original documents have been recorded.</p>}
        {held.length > 0 && <p className="mt-4 text-[13.5px]">Held by the office now: {held.map((r) => r.item).join(", ")}.</p>}
        <div className="mt-14 grid grid-cols-2 gap-10 text-[13px] text-neutral-600"><p className="border-t border-neutral-400 pt-1">Signature of the applicant</p><p className="border-t border-neutral-400 pt-1">Signature of the office</p></div>
      </article>
    </div>
  );
}
