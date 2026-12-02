"use client";
import { useMemo } from "react";
import qrcode from "qrcode-generator";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { useInst } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";

// The rider's bus pass (Eternity Operations 0317): the crew or the transport desk scan the QR or type the code to
// check it. Only the code is in the QR; checking it needs a crew or desk login.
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
    <Card className="mt-5 max-w-md">
      <CardHeader title="Bus pass" />
      <CardBody className="flex items-center gap-4">
        <svg width={132} height={132} viewBox={`-2 -2 ${path.n + 4} ${path.n + 4}`} role="img" aria-label={`Bus pass QR code for ${name}`} shapeRendering="crispEdges" className="shrink-0 rounded-sm bg-white">
          <path d={path.d} fill="#111" />
        </svg>
        <div className="min-w-0 text-[13px]">
          <div className="font-semibold text-ink-900">{name}</div>
          <div className="mt-1 font-mono text-[15px] tracking-wider text-ink-900">{group(pass.code)}</div>
          <div className="mt-1 text-ink-500">{pass.valid_to ? `Valid until ${new Date(`${pass.valid_to}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}` : higherWords("Valid this school year", inst)}</div>
          <div className="mt-1 text-[12px] text-ink-500">Show this to the bus crew when asked.</div>
        </div>
      </CardBody>
    </Card>
  );
}
