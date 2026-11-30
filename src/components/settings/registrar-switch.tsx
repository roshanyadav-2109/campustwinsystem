"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { setRegistrarAccreditation } from "@/app/dashboard/settings/positions/actions";

// "Registrar handles accreditation" (0270, 0272): set by the ERP coordinator; with none, by the head.
export function RegistrarSwitch({ on, canEdit, note }: { on: boolean; canEdit: boolean; note: string | null }) {
  const [val, setVal] = useState(on);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Card>
      <CardHeader title="Accreditation (NAAC / IQAC)" />
      <CardBody className="space-y-2 text-[13px]">
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={val} disabled={!canEdit || pending}
            onChange={(e) => { const next = e.target.checked; setVal(next); start(async () => { const r = await setRegistrarAccreditation(next); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error }); if (!r.ok) setVal(!next); else router.refresh(); }); }} />
          <span><span className="font-medium">Registrar handles accreditation</span><br />
            <span className="text-ink-500">Some colleges run NAAC and IQAC work from the Registrar&apos;s office. With this on, every Registrar gets the Accreditation page without a separate IQAC title.{note ? ` ${note}` : ""}</span></span>
        </label>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
      </CardBody>
    </Card>
  );
}
