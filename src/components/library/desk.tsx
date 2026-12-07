"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Card, Chip, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { ACCESS_LABEL, AUDIENCE_LABEL, KIND_LABEL, KIND_ORDER, type DeskHold, type OpacSetting, type Resource } from "@/lib/data/opac";
import { fmtDay } from "@/components/library/shared";
import { removeResource, saveResource, savePublicCatalogue, type ResourceInput } from "@/app/dashboard/library/opac-actions";
import { cancelHold, collectHold } from "@/app/dashboard/library/hold-actions";

type Msg = { ok: boolean; text: string } | null;

// ------------------------------------------------------------------ the queue of reservations
export function HoldQueue({ holds }: { holds: DeskHold[] }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>, done: string) =>
    start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error }); router.refresh(); });
  if (holds.length === 0) return <p className="ct-meta">No reservations right now.</p>;
  return (
    <div className="flex flex-col gap-3">
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      <table className="ct-table">
        <thead><tr><th>Book</th><th>Reserved by</th><th>Reserved on</th><th>Place</th><th /></tr></thead>
        <tbody>
          {holds.map((h) => (
            <tr key={h.id}>
              <td>{h.title}<div className="ct-meta">{h.author}</div></td>
              <td>{h.studentName}{h.admissionNo ? <div className="ct-meta">{h.admissionNo}</div> : null}</td>
              <td className="tabular-nums">{fmtDay(h.createdAt.slice(0, 10))}</td>
              <td>{h.status === "ready" ? <Chip tone="ok">Ready since {fmtDay((h.readyAt ?? "").slice(0, 10))}</Chip> : <span className="tabular-nums">Number {h.position}</span>}</td>
              <td className="text-right">
                <div className="flex justify-end gap-2">
                  {h.status === "ready" && <Btn size={28} disabled={pending} onClick={() => run(() => collectHold(h.id), "Marked collected. Issue the book.")}>Collected</Btn>}
                  <Btn size={28} kind="quiet" disabled={pending} onClick={() => run(() => cancelHold(h.id), "Cancelled.")}>Cancel</Btn>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ e-resources
const BLANK: ResourceInput = { id: null, kind: "database", title: "", url: "", fileUrl: "", provider: "", subject: "", access: "open", audience: "all", programmeId: "", note: "", description: "", active: true };
const fromResource = (r: Resource): ResourceInput => ({
  id: r.id, kind: r.kind, title: r.title, url: r.url, fileUrl: r.fileUrl ?? "", provider: r.provider ?? "", subject: r.subject ?? "", access: r.access,
  audience: r.audience, programmeId: r.programmeId ? String(r.programmeId) : "", note: r.note ?? "", description: r.description ?? "", active: r.active,
});

export function ResourceManager({ resources, programmes }: { resources: Resource[]; programmes: { id: number; label: string }[] }) {
  const uid = useId();
  const [form, setForm] = useState<ResourceInput | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const set = <K extends keyof ResourceInput>(k: K, v: ResourceInput[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const programmeName = (id: number | null) => programmes.find((p) => p.id === id)?.label ?? "a programme";
  const save = () => form && start(async () => {
    const r = await saveResource(form);
    setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
    if (r.ok) { setForm(null); router.refresh(); }
  });
  return (
    <div className="flex flex-col gap-4">
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      {form ? (
        <Card title={form.id ? "Edit the resource" : "Add an e-resource"}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Fld label="Title" htmlFor={`${uid}-t`}><Input id={`${uid}-t`} value={form.title} maxLength={160} onChange={(e) => set("title", e.target.value)} /></Fld>
            <Fld label="Kind" htmlFor={`${uid}-k`}>
              <Select id={`${uid}-k`} value={form.kind} onChange={(e) => set("kind", e.target.value)}>{KIND_ORDER.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</Select>
            </Fld>
            <Fld label="Link" htmlFor={`${uid}-u`} hint="Starts with https://"><Input id={`${uid}-u`} value={form.url} maxLength={1000} placeholder="https://" onChange={(e) => set("url", e.target.value)} /></Fld>
            <Fld label="File link (optional)" htmlFor={`${uid}-f`} hint="A file kept somewhere else; nothing is uploaded here."><Input id={`${uid}-f`} value={form.fileUrl} maxLength={1000} placeholder="https://" onChange={(e) => set("fileUrl", e.target.value)} /></Fld>
            <Fld label="Provider (optional)" htmlFor={`${uid}-p`}><Input id={`${uid}-p`} value={form.provider} maxLength={120} placeholder="For example INFLIBNET, DELNET, NDLI" onChange={(e) => set("provider", e.target.value)} /></Fld>
            <Fld label="Subject (optional)" htmlFor={`${uid}-s`}><Input id={`${uid}-s`} value={form.subject} maxLength={120} onChange={(e) => set("subject", e.target.value)} /></Fld>
            <Fld label="How it is reached" htmlFor={`${uid}-a`}>
              <Select id={`${uid}-a`} value={form.access} onChange={(e) => set("access", e.target.value)}>{Object.entries(ACCESS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
            </Fld>
            <Fld label="Who may see it" htmlFor={`${uid}-w`}>
              <Select id={`${uid}-w`} value={form.audience} onChange={(e) => set("audience", e.target.value)}>
                {Object.entries(AUDIENCE_LABEL).filter(([k]) => k !== "program" || programmes.length > 0).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Fld>
            {form.audience === "program" && (
              <Fld label="Programme" htmlFor={`${uid}-g`}>
                <Select id={`${uid}-g`} value={form.programmeId} onChange={(e) => set("programmeId", e.target.value)}>
                  <option value="">Choose a programme</option>
                  {programmes.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </Select>
              </Fld>
            )}
            <Fld label="Access note (optional)" htmlFor={`${uid}-n`} hint="For example: log in with the user id given by the library."><Input id={`${uid}-n`} value={form.note} maxLength={300} onChange={(e) => set("note", e.target.value)} /></Fld>
          </div>
          <Fld label="About it (optional)" htmlFor={`${uid}-d`} className="mt-3"><Textarea id={`${uid}-d`} rows={2} value={form.description} maxLength={400} onChange={(e) => set("description", e.target.value)} /></Fld>
          <label className="mt-3 flex items-center gap-2 text-[14px]"><input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} /> Shown to members</label>
          <div className="mt-4 flex justify-end gap-2">
            <Btn kind="quiet" disabled={pending} onClick={() => { setForm(null); setMsg(null); }}>Cancel</Btn>
            <Btn kind="primary" disabled={pending || !form.title.trim() || !form.url.trim()} onClick={save}>{pending ? "Saving" : "Save"}</Btn>
          </div>
        </Card>
      ) : (
        <div className="flex justify-end"><Btn kind="primary" onClick={() => { setForm({ ...BLANK }); setMsg(null); }}>Add an e-resource</Btn></div>
      )}
      {resources.length === 0 ? <p className="ct-meta">No e-resources yet. Add N-LIST, DELNET, NDLI or your own e-books and journals.</p> : (
        <table className="ct-table">
          <thead><tr><th>Resource</th><th>Reached</th><th>Seen by</th><th /></tr></thead>
          <tbody>
            {resources.map((r) => (
              <tr key={r.id}>
                <td>{r.title}{!r.active && <> <Chip>Hidden</Chip></>}<div className="ct-meta">{[KIND_LABEL[r.kind], r.provider, r.subject].filter(Boolean).join(", ")}</div></td>
                <td>{ACCESS_LABEL[r.access] ?? r.access}</td>
                <td>{r.audience === "program" ? programmeName(r.programmeId) : AUDIENCE_LABEL[r.audience] ?? r.audience}</td>
                <td className="text-right">
                  <div className="flex justify-end gap-2">
                    <Btn size={28} onClick={() => { setForm(fromResource(r)); setMsg(null); window.scrollTo({ top: 0 }); }}>Edit</Btn>
                    <Btn size={28} kind="quiet" disabled={pending} onClick={() => start(async () => {
                      if (!window.confirm(`Remove "${r.title}"? Its opening counts stay in the usage report.`)) return;
                      const x = await removeResource(r.id); setMsg(x.ok ? { ok: true, text: "Removed." } : { ok: false, text: x.error }); router.refresh();
                    })}>Remove</Btn>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ the public catalogue switch
export function PublicSwitch({ setting, address }: { setting: OpacSetting; address: string }) {
  const [on, setOn] = useState(setting.publicEnabled);
  const [intro, setIntro] = useState(setting.intro);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const save = (next: boolean) => start(async () => {
    const r = await savePublicCatalogue(next, intro);
    if (r.ok) { setOn(next); setMsg({ ok: true, text: r.message ?? "Saved." }); router.refresh(); } else setMsg({ ok: false, text: r.error });
  });
  return (
    <div className="flex max-w-[640px] flex-col gap-4">
      <p className="text-[14px]">
        The public catalogue is a page anyone can open without signing in: it shows the titles, where they are shelved and whether a copy is in.
        It never shows who has a book, and it needs no login. It is <b>{on ? "on" : "off"}</b>.
      </p>
      <Fld label="A line shown above the search (optional)" htmlFor="opac-intro" hint="For example the library timings.">
        <Textarea id="opac-intro" rows={2} maxLength={400} value={intro} onChange={(e) => setIntro(e.target.value)} />
      </Fld>
      <div className="flex gap-2">
        {on
          ? <><Btn kind="primary" disabled={pending} onClick={() => save(true)}>Save the line</Btn><Btn disabled={pending} onClick={() => save(false)}>Switch off</Btn></>
          : <Btn kind="primary" disabled={pending} onClick={() => save(true)}>Switch on</Btn>}
      </div>
      {on && <p className="text-[14px]">Share this address: <a href={address} target="_blank" rel="noopener noreferrer" className="font-medium text-[var(--ct-link,#2a5ee0)] hover:underline">{address}</a></p>}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </div>
  );
}
