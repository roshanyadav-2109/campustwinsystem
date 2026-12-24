"use client";
import { useMemo } from "react";
import qrcode from "qrcode-generator";
import { useInst } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";
import { FactsTable } from "@/ui/kit";

// The rider's bus pass (Eternity Operations 0317), in the side panel: the crew or the transport desk scan the QR or type the code
// to check it. Only the code is in the QR; checking it needs a crew or desk login.
export type BusPass = { code: string; valid_to: string | null; status: string; issued_at: string };

const group = (c: string) => c.replace(/(.{4})(?=.)/g, "$1 ");

export function BusPassCard({ pass, name }: { pass: BusPass; name: string }) {
  const inst = useInst();
  const path = useMemo(() => {
    const q = qrcode(0, "M"); q.addData(pass.code); q.make();
    const n = q.getModuleCount(); let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { d, n };
  }, [pass.code]);
  return (
    <>
      <svg width={220} height={220} viewBox={`-2 -2 ${path.n + 4} ${path.n + 4}`} role="img" aria-label={`Bus pass QR code for ${name}`} shapeRendering="crispEdges" className="mx-auto rounded-lg bg-white">
        <path d={path.d} fill="#111" />
      </svg>
      <p className="my-5 text-center">Show this to the bus crew when asked.</p>
      <FactsTable facts={[["Student", name], ["Code", <span key="c" className="font-mono text-[15px]">{group(pass.code)}</span>],
        ["Valid until", pass.valid_to ? new Date(`${pass.valid_to}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }) : higherWords("The end of this school year", inst)]]} />
    </>
  );
}
