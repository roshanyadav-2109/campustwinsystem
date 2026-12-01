import Link from "next/link";
import { notFound } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, btnGhost } from "@/components/ui";
import { fmtTime } from "@/lib/format";
import { qrSvg, code128Svg } from "@/lib/qr";

export const metadata = { title: "Visitor badge" };

// A visitor badge to print: the QR (and barcode) hold the badge number, which the gate scan already reads to sign the
// visitor in and out (0319 ops_gate_scan). Row security decides who may open it (staff of that desk or gate).
export default async function Badge({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const ctx = await getOpsCtx();
  const { data } = await loose(ctx.db).schema("ops").from("visitor").select("id, name, purpose, meeting, badge_no, vehicle, in_at, out_at").eq("id", id).maybeSingle();
  const v = data as { id: number; name: string; purpose: string | null; meeting: string | null; badge_no: string | null; vehicle: string | null; in_at: string; out_at: string | null } | null;
  if (!v) notFound();
  const day = new Date(v.in_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  return (
    <div className="mx-auto max-w-md">
      <div className="print:hidden"><PageHeader title="Visitor badge" sub="Use the browser's Print. The gate scans the code when the visitor leaves."><Link href="/front-desk" className={btnGhost}>Front desk</Link></PageHeader></div>
      <div className="break-inside-avoid rounded-md border-2 border-black bg-white p-4 text-black">
        <p className="text-[12px] uppercase tracking-wide">{ctx.school.shortName ?? ctx.school.name} · Visitor</p>
        <p className="mt-1 text-[22px] font-semibold leading-tight">{v.name}</p>
        <p className="text-[13px]">{[v.purpose, v.meeting ? `to meet ${v.meeting}` : null].filter(Boolean).join(", ")}</p>
        <p className="text-[13px]">{day}, in at {fmtTime(v.in_at)}{v.vehicle ? ` · ${v.vehicle}` : ""}</p>
        {v.badge_no ? (
          <div className="mt-3 flex items-center gap-4">
            <span dangerouslySetInnerHTML={{ __html: qrSvg(v.badge_no, 110, "Visitor badge code") }} />
            <div>
              <p className="font-mono text-[20px] font-semibold">{v.badge_no}</p>
              <span dangerouslySetInnerHTML={{ __html: code128Svg(v.badge_no, 34, 1.4) }} />
            </div>
          </div>
        ) : <p className="mt-3 text-[13px]">No badge number was given: add one when signing the visitor in so the gate can scan it.</p>}
        {v.out_at && <p className="mt-2 text-[13px] font-semibold">Signed out at {fmtTime(v.out_at)}. This badge is no longer valid.</p>}
      </div>
    </div>
  );
}
