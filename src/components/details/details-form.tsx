"use client";
// Personal details as the application form the student once filled in (owner, 27 Dec 2026): a block for each section, every value
// in its own box. What the student may change (photo, phone, APAAR ID, parents' phone and email) can be typed in and is saved
// together; everything else is held by the office and stands locked.
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PhotoUpload } from "@/components/photo-upload";
import { PhoneInput } from "@/ui/phone-input";
import { Icon, StateButton, type ButtonState } from "@/ui/kit";
import { saveMyDetails, signMyPhotoUpload, saveMyPhoto, removeMyPhoto, type SaveInput } from "@/app/dashboard/details/actions";
import { StaffFace } from "@/ui/student-name";

export type OwnField = { kind: "phone" } | { kind: "apaar"; higherEd: boolean } | { kind: "parent"; id: number; key: "phone" | "email" };
export type DetailField = { section: string; label: string; value: string; /** important, and nobody has filled it in */ gap: boolean; edit?: OwnField; /** a teacher named in the box, for the photo */ staffId?: number | null };

const read = (all: SaveInput, f: OwnField) => (f.kind === "phone" ? all.phone : f.kind === "apaar" ? all.apaarId : all.parents.find((p) => p.id === f.id)?.[f.key] ?? "");
const write = (all: SaveInput, f: OwnField, v: string): SaveInput =>
  f.kind === "phone" ? { ...all, phone: v } : f.kind === "apaar" ? { ...all, apaarId: v } : { ...all, parents: all.parents.map((p) => (p.id === f.id ? { ...p, [f.key]: v } : p)) };

export function DetailsForm({ fields, own, photo }: { fields: DetailField[]; /** what the student may change; null for a parent */ own: SaveInput | null; photo: { url: string | null; name: string; gender: string | null } | null }) {
  const router = useRouter();
  const [now, setNow] = useState<SaveInput | null>(own);
  const [saved, setSaved] = useState<SaveInput | null>(own);
  const [state, setState] = useState<ButtonState>("ready");
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const changed = JSON.stringify(now) !== JSON.stringify(saved);
  const sections = [...new Set(fields.map((f) => f.section))];
  const type = (f: OwnField, v: string) => { setNow((c) => c && write(c, f, v)); setState("ready"); setError(null); };
  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!now || !changed) return;
    setError(null); setState("working");
    start(async () => {
      const r = await saveMyDetails(now).catch(() => ({ ok: false as const, error: "That did not go through. Check your connection and try again." }));
      if (r.ok) { setSaved(now); setState("done"); router.refresh(); } else { setError(r.error); setState("failed"); }
    });
  }
  return (
    <form onSubmit={save} className="ct-form">
      {sections.map((s, i) => (
        <section key={s} aria-label={s}>
          <h2>{s}</h2>
          {i === 0 && photo && <div className="ct-form-photo"><PhotoUpload url={photo.url} name={photo.name} gender={photo.gender} sign={signMyPhotoUpload} save={saveMyPhoto} remove={removeMyPhoto} /></div>}
          <div className="ct-form-grid">
            {fields.filter((f) => f.section === s).map((f) => <Box key={f.label} f={f} value={f.edit && now ? read(now, f.edit) : null} onChange={(v) => f.edit && type(f.edit, v)} />)}
          </div>
        </section>
      ))}
      {now && (changed || state !== "ready") && (
        <div className="ct-form-save">
          {error && <p role="alert" className="kc-warn"><Icon name="warning-circle" size={18} />{error}</p>}
          <StateButton type="submit" state={state} ready="Save changes" working="Saving" done="Saved" disabled={!changed} />
        </div>
      )}
    </form>
  );
}

function Box({ f, value, onChange }: { f: DetailField; /** null: locked */ value: string | null; onChange: (v: string) => void }) {
  const id = useId(), e = f.edit;
  const long = f.value.length > 34, email = e?.kind === "parent" && e.key === "email";
  return (
    <div className={long ? "is-long" : undefined}>
      <label htmlFor={id}>{f.label}{f.staffId ? <> <StaffFace id={f.staffId} name={f.value} size={24} /></> : null}</label>
      {value === null || !e ? (
        <input id={id} readOnly value={f.value} title={f.value || undefined} placeholder={f.gap ? "To be added" : "Not recorded"} className="ct-form-in is-locked" data-gap={f.gap ? "" : undefined} />
      ) : e.kind === "apaar" ? (
        <input id={id} value={value} inputMode="numeric" maxLength={14} placeholder="12 digits, from DigiLocker" onChange={(x) => onChange(x.target.value)} className="ct-form-in" />
      ) : email ? (
        <input id={id} type="email" value={value} maxLength={120} placeholder="Your parent signs in with this" onChange={(x) => onChange(x.target.value)} className="ct-form-in" />
      ) : <PhoneInput id={id} value={value} onChange={onChange} />}
    </div>
  );
}
