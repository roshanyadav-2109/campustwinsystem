"use client";
// One detail a student may change themselves: their phone, their APAAR ID, a parent's phone or email. Opens in the side panel
// from Personal details. saveMyDetails takes all of them at once, so the ones not being changed are sent as they are.
import { useState, useTransition } from "react";
import { PhoneInput } from "@/ui/phone-input";
import { Field, Input } from "@/components/ui/field";
import { StateButton, type ButtonState } from "@/ui/kit";
import { saveMyDetails, type SaveInput } from "@/app/dashboard/details/actions";

export type OwnField = { kind: "phone" } | { kind: "apaar"; higherEd: boolean } | { kind: "parent"; id: number; key: "phone" | "email" };

export function EditOwnDetail({ field, label, all }: { field: OwnField; label: string; all: SaveInput }) {
  const first = field.kind === "phone" ? all.phone : field.kind === "apaar" ? all.apaarId : all.parents.find((p) => p.id === field.id)?.[field.key] ?? "";
  const [value, setValue] = useState(first);
  const [state, setState] = useState<ButtonState>("ready");
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const email = field.kind === "parent" && field.key === "email";
  const apaar = field.kind === "apaar", tel = !email && !apaar;
  const hint = email ? "Your parent signs in with this email."
    : field.kind === "apaar" ? (field.higherEd ? "12 digits, from DigiLocker or your ABC account. The ABC ID is the same number." : "12 digits, from DigiLocker or your APAAR card.") : undefined;

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setState("working");
    start(async () => {
      const res = await saveMyDetails({
        phone: field.kind === "phone" ? value : all.phone,
        apaarId: field.kind === "apaar" ? value : all.apaarId,
        parents: field.kind === "parent" ? all.parents.map((p) => (p.id === field.id ? { ...p, [field.key]: value } : p)) : all.parents,
      });
      if (res.ok) setState("done"); else { setError(res.error); setState("failed"); }
    });
  }
  return (
    <form onSubmit={save} className="space-y-5">
      <Field label={label} htmlFor="own-detail" hint={hint} error={error}>
        {tel ? <PhoneInput id="own-detail" value={value} onChange={(x) => { setValue(x); setState("ready"); setError(null); }} /> : <Input id="own-detail" value={value} aria-invalid={!!error} type={email ? "email" : "text"} inputMode={email ? "email" : "numeric"}
          maxLength={email ? 120 : 14} onChange={(e) => { setValue(e.target.value); setState("ready"); setError(null); }} />}
      </Field>
      <StateButton type="submit" state={state} ready="Save" working="Saving" done="Saved" disabled={state === "ready" && value === first} />
    </form>
  );
}
