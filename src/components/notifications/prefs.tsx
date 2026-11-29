"use client";
import { useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { setPref, type Pref } from "@/app/dashboard/notifications/prefs-actions";

const MODES: { v: Pref["mode"]; l: string }[] = [
  { v: "immediate", l: "Straight away" },
  { v: "digest", l: "Daily digest (7 pm)" },
  { v: "off", l: "Only in the app" },
];

// How I am told: per kind of message. Everything still appears in Notifications; this decides SMS, WhatsApp and email.
export function NotificationPrefs({ prefs }: { prefs: Pref[] }) {
  const [rows, setRows] = useState(prefs);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader title="How I am told" action={msg ? <span role={msg.ok ? "status" : "alert"} className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</span> : undefined} />
      <CardBody className="p-0 text-[13px]">
        <p className="px-4 pt-3 text-[12px] text-ink-500">Everything still appears here in Notifications. This decides SMS, WhatsApp and email. Urgent messages always come straight away.</p>
        <ul className="mt-2">{rows.map((r) => (
          <li key={r.event_key} className="flex items-center justify-between gap-3 border-t border-hair px-4 py-1.5">
            <span className="text-ink-900">{r.label}</span>
            {r.urgent ? <span className="text-[12px] text-ink-500">Straight away (urgent)</span> : (
              <Select className="h-8 w-48 text-[12px]" aria-label={`How I am told: ${r.label}`} value={r.mode} disabled={pending}
                onChange={(e) => { const mode = e.target.value as Pref["mode"]; const before = r.mode;
                  setRows((x) => x.map((y) => (y.event_key === r.event_key ? { ...y, mode } : y)));
                  start(async () => { const res = await setPref(r.event_key, mode); setMsg(res.ok ? { ok: true, text: res.message } : { ok: false, text: res.error });
                    if (!res.ok) setRows((x) => x.map((y) => (y.event_key === r.event_key ? { ...y, mode: before } : y))); }); }}>
                {MODES.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
              </Select>)}
          </li>))}</ul>
      </CardBody>
    </Card>
  );
}
