"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { grantSupport, revokeSupport } from "@/app/dashboard/settings/support/actions";
import { istShort } from "@/lib/ist";

type Officer = {
  id: number; name: string; email: string; phone: string | null;
  grant: { id: number; expires_at: string; can_write: boolean; granted_by: string | null } | null;
  request: { id: number; note: string | null; at: string } | null;
};
type History = { officer: string; at: string; expires_at: string; can_write: boolean; granted_by: string | null; revoked_at: string | null; revoked_by: string | null };
export type SupportInfo = { can_grant: boolean; officers: Officer[]; history: History[] };

const LENGTHS: [number, string][] = [[2, "2 hours"], [24, "24 hours"], [168, "7 days"]];

export function SupportAccess({ info }: { info: SupportInfo }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [hours, setHours] = useState<Record<number, number>>({});
  const [write, setWrite] = useState<Record<number, boolean>>({});
  const run = (f: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>) =>
    start(async () => { const r = await f(); setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Your CampusTwin support officer" />
        <CardBody className="space-y-4">
          {info.officers.length === 0 && <p className="text-[13px] text-ink-700">No support officer is assigned to your institution yet. Contact CampusTwin.</p>}
          {info.officers.map((o) => (
            <div key={o.id} className="space-y-3 rounded-sm border border-hair p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[14px] font-semibold text-ink-900">{o.name}</p>
                  <p className="text-[13px] text-ink-700">{o.email}{o.phone ? ` · ${o.phone}` : ""}</p>
                </div>
                {o.grant
                  ? <span className="rounded-sm bg-[#f4f5f5] px-2 py-1 text-[12.5px] font-medium text-[#2a5ee0]">Allowed until {istShort(o.grant.expires_at)} · {o.grant.can_write ? "can make changes" : "read-only"}</span>
                  : <span className="rounded-sm bg-panel px-2 py-1 text-[12.5px] text-ink-700">No access</span>}
              </div>
              {o.request && !o.grant && (
                <p className="rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                  Asked for access on {istShort(o.request.at)}{o.request.note ? `: “${o.request.note}”` : "."}
                </p>
              )}
              {info.can_grant && (o.grant ? (
                <Button variant="subtle" disabled={pending} onClick={() => run(() => revokeSupport(o.grant!.id))}>End access now</Button>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-[13px] text-ink-700" htmlFor={`sh-${o.id}`}>Let them in for</label>
                  <select id={`sh-${o.id}`} className="h-9 rounded-sm border border-hair bg-surface px-2 text-[13px]" value={hours[o.id] ?? 24}
                    onChange={(e) => setHours({ ...hours, [o.id]: Number(e.target.value) })}>
                    {LENGTHS.map(([h, l]) => <option key={h} value={h}>{l}</option>)}
                  </select>
                  <label className="flex items-center gap-1.5 text-[13px] text-ink-700">
                    <input type="checkbox" checked={!!write[o.id]} onChange={(e) => setWrite({ ...write, [o.id]: e.target.checked })} />
                    Allow changes: setup, roles and data import (default: look only)
                  </label>
                  <Button disabled={pending} onClick={() => run(() => grantSupport(o.id, hours[o.id] ?? 24, !!write[o.id]))}>Allow access</Button>
                </div>
              ))}
            </div>
          ))}
          {!info.can_grant && info.officers.length > 0 && <p className="text-[13px] text-ink-500">Only the head of the institution can let support in.</p>}
          {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
          <p className="text-[12.5px] text-ink-500">With changes allowed, support can work on this website as your ERP coordinator: setup, classes and courses, roles and positions (never the Head or Founder), allotments, files and storage, and adding or importing students, parents and staff from Excel. Even with access, support never sees medical records, salaries, identity documents, marks, fees or payment keys, and can&apos;t grant support access. Access ends by itself at the time you choose, or when you withdraw it. Every page they open and every change they make is in Settings → Access log, marked “CampusTwin Support”.</p>
        </CardBody>
      </Card>

      {info.history.length > 0 && (
        <Card>
          <CardHeader title="Earlier access" />
          <CardBody>
            <ul className="divide-y divide-hair text-[13px]">
              {info.history.map((h, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                  <span className="text-ink-900">{h.officer} · {h.can_write ? "can make changes" : "read-only"}{h.granted_by ? ` · allowed by ${h.granted_by}` : ""}</span>
                  <span className="tabular text-ink-500">{istShort(h.at)} → {h.revoked_at ? `ended ${istShort(h.revoked_at)}${h.revoked_by ? ` by ${h.revoked_by}` : ""}` : istShort(h.expires_at)}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
