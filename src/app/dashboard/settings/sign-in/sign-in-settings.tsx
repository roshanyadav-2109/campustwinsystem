"use client";
import { useInst } from "@/i18n/provider";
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
  const inst = useInst();
  const router = useRouter();
  const [methods, setMethods] = useState<string[]>(settings.methods.filter((m) => m !== "email"));
  const [follows, setFollows] = useState(settings.storage_follows);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const edit = settings.can_edit && !pending;
  const toggle = (v: string, on: boolean) => setMethods((m) => (on ? [...new Set([...m, v])] : m.filter((x) => x !== v)));
  const save = () => {
    setMsg(null);
    if (!methods.length) { setMsg({ ok: false, text: "Keep at least one way to sign in." }); return; }
    start(async () => {
      const r = await saveSignInSettings(methods, follows);
      setMsg(r.ok ? { ok: true, text: "Saved. The sign-in page now shows the ways you chose." } : { ok: false, text: r.error });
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
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Students' files" />
        <CardBody className="space-y-2 pt-3">
          <label className="flex items-start gap-2 text-[14px] text-ink-900">
            <input type="checkbox" className="mt-1" checked={follows} disabled={!edit} onChange={(e) => setFollows(e.target.checked)} />
            <span>
              <span className="font-medium">Students&apos; files go to the Drive of the account they sign in with</span>
              <span className="block text-[12.5px] text-ink-500">
                When a student or parent signs in with Google, they are also asked to let CampusTwin keep their homework in their own Google Drive
                (OneDrive for Microsoft), so there is no separate connect step. CampusTwin can only see the files it puts there. Anyone who says no still
                signs in, and their files go to the {inst}&apos;s storage.
              </span>
            </span>
          </label>
          {follows && !settings.own_drive && (
            <p className="text-[12.5px] text-ink-700">Hand-ins are set to go to the institution&apos;s storage in Files and storage, so the files stay there until that is changed.</p>
          )}
          {msg && <p className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`} role="status">{msg.text}</p>}
          {settings.can_edit && <Button onClick={save} disabled={pending}>{pending ? "Saving" : "Save"}</Button>}
        </CardBody>
      </Card>
    </div>
  );
}
