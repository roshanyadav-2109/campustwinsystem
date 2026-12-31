"use client";
import { useState } from "react";
import { LiveSwitch, SettingRow, SettingRows } from "@/components/settings/kit";
import { saveSignInSettings, type SignInSettings } from "./actions";

const METHODS = [
  { v: "google", label: "Google", help: "Gmail and Google Workspace" },
  { v: "microsoft", label: "Microsoft", help: "Outlook, Hotmail and Microsoft 365" },
  { v: "zoho", label: "Zoho", help: "Zoho Mail and Zoho Workplace" },
];

/** Each way to sign in is a switch, saved at once. At least one stays on. who: "students, parents and staff". */
export function SignInSettingsCard({ settings, who }: { settings: SignInSettings; who: string }) {
  const [methods, setMethods] = useState<string[]>(settings.methods.filter((m) => m !== "email"));
  const save = (v: string) => async (on: boolean) => {
    const next = on ? [...new Set([...methods, v])] : methods.filter((x) => x !== v);
    if (!next.length) return { ok: false, error: "Keep at least one way to sign in." };
    const r = await saveSignInSettings(next);
    if (r.ok) setMethods(next);
    return r;
  };
  return (
    <SettingRows title={`How ${who} sign in`}>
      {METHODS.map((m) => {
        const last = methods.length === 1 && methods[0] === m.v;
        return (
          <SettingRow key={m.v} label={m.label} help={m.help}>
            <LiveSwitch checked={methods.includes(m.v)} label={`Sign in with ${m.label}`} disabled={!settings.can_edit} save={save(m.v)}
              askOff={last ? undefined : { title: `Turn off ${m.label}?`, text: `Any ${who} who use ${m.label} can no longer sign in with it.`, confirm: `Turn off ${m.label}` }} />
          </SettingRow>
        );
      })}
    </SettingRows>
  );
}
