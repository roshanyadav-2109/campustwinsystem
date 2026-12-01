"use client";
import { useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { setAlumniShare } from "@/app/dashboard/settings/linked/people-actions";

// The student's own choice (0574): when they graduate, their name, programme and batch go to the institution's alumni
// association (Eternity Alumni). Email and phone go only if they tick them here.
export function AlumniShare({ email, phone }: { email: boolean; phone: boolean }) {
  const [e, setE] = useState(email);
  const [p, setP] = useState(phone);
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader title="Alumni association" />
      <CardBody className="space-y-2.5">
        <p className="text-[13px] text-ink-500">When you graduate, your name, programme and batch are added to the alumni association. Choose what else it may have, so it can reach you.</p>
        <label className="flex items-center gap-2 text-[13.5px] text-ink-900"><input type="checkbox" checked={e} onChange={(x) => setE(x.target.checked)} /> My email</label>
        <label className="flex items-center gap-2 text-[13.5px] text-ink-900"><input type="checkbox" checked={p} onChange={(x) => setP(x.target.checked)} /> My phone number</label>
        <div className="flex items-center gap-3">
          <Button size="sm" disabled={busy} onClick={() => start(async () => { const r = await setAlumniShare(e, p); setMsg(r.ok ? r.message : r.error); })}>Save</Button>
          {msg && <span role="status" className="text-[13px] text-ink-500">{msg}</span>}
        </div>
      </CardBody>
    </Card>
  );
}
