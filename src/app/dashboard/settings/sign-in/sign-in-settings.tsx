"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { saveSignInSettings, type SignInSettings } from "./actions";

const METHODS = [
  { v: "google", label: "Google", hint: "Gmail and Google Workspace accounts" },
  { v: "microsoft", label: "Microsoft", hint: "Outlook, Hotmail and Microsoft 365 work or school accounts" },
];

export function SignInSettingsCard({ settings }: { settings: SignInSettings }) {
  const router = useRouter();
  const [methods, setMethods] = useState<string[]>(settings.methods.filter((m) => m !== "email"));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const edit = settings.can_edit && !pending;
  const toggle = (v: string, on: boolean) => setMethods((m) => (on ? [...new Set([...m, v])] : m.filter((x) => x !== v)));
  const save = () => {
    setMsg(null);
    if (!methods.length) { setMsg({ ok: false, text: "Keep at least one way to sign in." }); return; }
    start(async () => {
      const r = await saveSignInSettings(methods);
      setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Ways to sign in" />
        <CardBody className="space-y-2 pt-3">
          {METHODS.map((m) => (
            <label key={m.v} className="flex items-start gap-2 text-[14px] text-ink-900">
              <input type="checkbox" className="mt-1" checked={methods.includes(m.v)} disabled={!edit} onChange={(e) => toggle(m.v, e.target.checked)} />
              <span><span className="font-medium">{m.label}</span><span className="block text-[12.5px] text-ink-500">{m.hint}</span></span>
            </label>
          ))}
          {msg && <p className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`} role="status">{msg.text}</p>}
          {settings.can_edit && <Button onClick={save} disabled={pending}>{pending ? "Saving" : "Save"}</Button>}
        </CardBody>
      </Card>
    </div>
  );
}
