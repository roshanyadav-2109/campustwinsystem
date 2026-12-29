"use client";
import { useState, useTransition } from "react";
import { ActForm } from "@/components/console/link-forms";
import { btnDanger, btnGhost, btnPrimary, inputCls, labelCls } from "@/components/console/ui";
import { dropAiKey, findModels, saveAiKey, setAiJob, testAiKey } from "@/app/console/ai-actions";

export type KeyRow = { id: number; name: string; kind: string; base_url: string | null; model: string | null; config: { agent_id?: string; from_number?: string } | null; last4: string; test_ok: boolean | null; test_note: string | null; tested: string | null; jobs: string[] };
export type JobRow = { feature: string; name: string; key_id: number | null; paise_per_minute: number | null; max_minutes: number };
export const KIND_NAME: Record<string, string> = { gemini: "Google Gemini", openai: "OpenAI", claude: "Claude", other: "Any other AI company", bolna: "Bolna (phone calls)" };
const hint = "mt-1 text-[12.5px] text-cx-muted";

/** Add a key or change one. The key itself is typed here once and never shown again. */
export function KeyForm({ k }: { k?: KeyRow }) {
  const [kind, setKind] = useState(k?.kind ?? "gemini"), [base, setBase] = useState(k?.base_url ?? ""), [secret, setSecret] = useState(""), [model, setModel] = useState(k?.model ?? "");
  const [models, setModels] = useState<string[]>([]), [note, setNote] = useState(""), [busy, go] = useTransition();
  const i = `k${k?.id ?? "new"}`, calls = kind === "bolna";
  return (
    <ActForm action={async (p, f) => { const r = await saveAiKey(p, f); setSecret(""); return r; }} submit={k ? "Save and test" : "Add and test"} btn={btnPrimary} className="space-y-4">
      {k && <input type="hidden" name="id" value={k.id} />}
      <div><label htmlFor={`${i}-kind`} className={labelCls}>Company</label>
        <select id={`${i}-kind`} name="kind" value={kind} onChange={(e) => { setKind(e.target.value); setModels([]); setModel(""); setNote(""); }} className={inputCls}>{Object.entries(KIND_NAME).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></div>
      <div><label htmlFor={`${i}-name`} className={labelCls}>Name</label><input id={`${i}-name`} name="name" required minLength={2} maxLength={60} defaultValue={k?.name} placeholder="Main key" className={inputCls} /></div>
      {kind === "other" && <div><label htmlFor={`${i}-base`} className={labelCls}>API address</label><input id={`${i}-base`} name="base_url" type="url" required maxLength={300} value={base} onChange={(e) => setBase(e.target.value)} placeholder="https://api.company.com/v1" className={inputCls} />
        <p className={hint}>From the company&apos;s help page. It must work the same way as OpenAI, as most do.</p></div>}
      <div><label htmlFor={`${i}-secret`} className={labelCls}>API key</label><input id={`${i}-secret`} name="secret" type="password" autoComplete="new-password" spellCheck={false} required={!k} maxLength={4000} value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={k ? `Saved, ends in ${k.last4}` : ""} className={inputCls} />
        {k && <p className={hint}>Leave empty to keep the saved key.</p>}</div>
      {calls ? (
        <>
          <div><label htmlFor={`${i}-agent`} className={labelCls}>Agent id</label><input id={`${i}-agent`} name="agent_id" required maxLength={36} pattern="[0-9a-fA-F\-]{36}" defaultValue={k?.config?.agent_id} className={inputCls} /></div>
          <div><label htmlFor={`${i}-from`} className={labelCls}>Calls come from this number</label><input id={`${i}-from`} name="from_number" maxLength={20} defaultValue={k?.config?.from_number} placeholder="+918012345678" className={inputCls} /></div>
        </>
      ) : (
        <div><label htmlFor={`${i}-model`} className={labelCls}>Model</label><input id={`${i}-model`} name="model" required maxLength={120} list={`${i}-models`} value={model} onChange={(e) => setModel(e.target.value)} autoComplete="off" className={inputCls} />
          <datalist id={`${i}-models`}>{models.map((m) => <option key={m} value={m} />)}</datalist>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" disabled={busy} className={btnGhost} onClick={() => go(async () => { const r = await findModels({ id: k?.id ?? null, kind, base_url: base, secret }); setModels(r.models); setNote(r.error ?? `${r.models.length} found. Choose one in the box.`); })}>{busy ? "Looking" : "Find models"}</button>
            {note && <span role="status" className="text-[12.5px] text-cx-text-2">{note}</span>}
          </div></div>
      )}
    </ActForm>
  );
}

export function KeyCard({ k }: { k: KeyRow }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[14px] font-medium text-cx-text">{k.name}</p>
          <p className="mt-0.5 break-all text-[13px] text-cx-text-2">{[KIND_NAME[k.kind], k.model].filter(Boolean).join(", ")}</p>
          <p className="mt-0.5 text-[13px] text-cx-muted">Key ends in {k.last4}</p>
          <p className={`mt-1.5 text-[13px] font-medium ${k.test_ok ? "text-emerald-700" : k.test_ok === false ? "text-rose-700" : "text-cx-text-2"}`}>{k.test_ok ? "✓ Works" : k.test_ok === false ? `✕ ${k.test_note ?? "Does not work"}` : "Not tested"}{k.tested && <span className="font-normal text-cx-muted">, {k.tested}</span>}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ActForm action={testAiKey} submit="Test" btn={btnGhost}><input type="hidden" name="id" value={k.id} /></ActForm>
          <button type="button" className={btnGhost} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : "Change"}</button>
        </div>
      </div>
      {open && <div className="mt-4 space-y-5 rounded-lg border border-cx-line p-4"><KeyForm k={k} />
        {k.jobs.length ? <p className="text-[13px] text-cx-text-2">To remove it, first choose another key for {k.jobs.join(", ")}.</p> : <ActForm action={dropAiKey} submit="Remove this key" btn={btnDanger}><input type="hidden" name="id" value={k.id} /></ActForm>}</div>}
    </li>
  );
}

export function JobForm({ j, keys }: { j: JobRow; keys: KeyRow[] }) {
  const calls = j.feature === "ai_calling", minutes = calls || j.feature === "call_summary";
  const fit = keys.filter((k) => (k.kind === "bolna") === calls && !(j.feature === "call_summary" && k.kind === "claude"));
  return (
    <li className="px-5 py-4">
      <ActForm action={setAiJob} submit="Save" btn={btnGhost} className="flex flex-wrap items-end gap-3">
        <div key={`${j.key_id}-${j.paise_per_minute}-${j.max_minutes}`} className="contents">
        <input type="hidden" name="feature" value={j.feature} />
        <p className="w-full text-[14px] font-medium text-cx-text sm:w-36 sm:pb-2">{j.name}</p>
        <div className="min-w-[150px] flex-1"><label htmlFor={`j-${j.feature}`} className={labelCls}>Key</label>
          <select id={`j-${j.feature}`} name="key" defaultValue={j.key_id ?? ""} className={inputCls}><option value="">{fit.length ? "Not chosen" : calls ? "Add a Bolna key first" : "Add a key first"}</option>{fit.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></div>
        {minutes && <div className="w-24"><label htmlFor={`p-${j.feature}`} className={labelCls}>₹ a minute</label><input id={`p-${j.feature}`} name="price" type="number" min={0.01} max={1000} step="0.01" defaultValue={j.paise_per_minute ? j.paise_per_minute / 100 : ""} className={inputCls} /></div>}
        {calls && <div className="w-28"><label htmlFor="j-max" className={labelCls}>Most minutes</label><input id="j-max" name="max" type="number" min={1} max={30} defaultValue={j.max_minutes} className={inputCls} /></div>}
        </div>
      </ActForm>
    </li>
  );
}
