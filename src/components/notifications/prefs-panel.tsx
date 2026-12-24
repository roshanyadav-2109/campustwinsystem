"use client";
// How a student or parent is told, for each kind of message: a list of choices in the side panel, each saved at once.
import { useState, useTransition } from "react";
import { Field, Select } from "@/components/ui/field";
import { Facts } from "@/components/student/record-list";
import { setPref, type Pref } from "@/app/dashboard/notifications/prefs-actions";

const MODES: { v: Pref["mode"]; l: string }[] = [{ v: "immediate", l: "Straight away" }, { v: "digest", l: "Once a day, at 7 pm" }, { v: "off", l: "Only in the app" }];

export function PrefsPanel({ prefs }: { prefs: Pref[] }) {
  const [rows, setRows] = useState(prefs);
  const [said, setSaid] = useState<{ key: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const urgent = rows.filter((r) => r.urgent);
  const change = (r: Pref, mode: Pref["mode"]) => {
    const put = (m: Pref["mode"]) => setRows((x) => x.map((y) => (y.event_key === r.event_key ? { ...y, mode: m } : y)));
    put(mode); setSaid(null);
    start(async () => {
      const res = await setPref(r.event_key, mode);
      if (!res.ok) put(r.mode);
      setSaid({ key: r.event_key, error: res.ok ? undefined : res.error });
    });
  };
  return (
    <div className="space-y-5">
      <p className="text-[14px] text-ink-900 lg:text-[13.5px]">For SMS, WhatsApp and email. The app shows everything.</p>
      {rows.filter((r) => !r.urgent).map((r) => (
        <Field key={r.event_key} label={r.label} htmlFor={`np-${r.event_key}`} error={said?.key === r.event_key ? said.error : undefined} hint={said?.key === r.event_key && !said.error ? "Saved" : undefined}>
          <Select id={`np-${r.event_key}`} value={r.mode} disabled={pending} onChange={(e) => change(r, e.target.value as Pref["mode"])}>
            {MODES.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
          </Select>
        </Field>
      ))}
      {urgent.length > 0 && <Facts facts={urgent.map((r) => [r.label, "Straight away, urgent"])} />}
    </div>
  );
}
