"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { Note, day } from "@/components/graduation/bits";
import { PortfolioView, SECTIONS, VIS, type ViewItem } from "@/components/portfolio/portfolio-view";
import { FileLink } from "@/components/portfolio/portfolio-controls";
import { signPortfolioFile, savePortfolioItem, deletePortfolioItem, setVisibility, createShare, revokeShare, type PortfolioItem } from "@/app/dashboard/portfolio/actions";

export type Share = { id: number; token: string; label: string | null; expires_at: string; revoked_at: string | null; views: number };
const blank = (studentId: number) => ({ id: null as number | null, studentId, section: "project", title: "", organisation: "", startedOn: "", endedOn: "", description: "", linkUrl: "", fileKey: null as string | null, fileName: null as string | null, visibility: "institution" });

// The student's own portfolio: add, change and remove items, choose who sees each, and share by link.
export function PortfolioEditor({ studentId, items, shares, shareBase, higherEd }: { studentId: number; items: PortfolioItem[]; shares: Share[]; shareBase: string; higherEd: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState<ReturnType<typeof blank> | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [uploading, setUploading] = useState(false);
  const view: ViewItem[] = items.map((i) => ({ ...i, has_file: !!i.file_key, verified: !!i.verified_at }));

  const edit = (it: PortfolioItem) => setForm({ id: it.id, studentId, section: it.section, title: it.title, organisation: it.organisation ?? "", startedOn: it.started_on ?? "",
    endedOn: it.ended_on ?? "", description: it.description ?? "", linkUrl: it.link_url ?? "", fileKey: it.file_key, fileName: it.file_name, visibility: it.visibility });
  const upload = async (file: File) => {
    setUploading(true); setMsg(null);
    try {
      const s = await signPortfolioFile(studentId, file.type, file.size);
      if (!s.ok) { setMsg({ ok: false, text: s.error }); return; }
      const put = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!put.ok) { setMsg({ ok: false, text: "The upload did not finish. Try again." }); return; }
      setForm((f) => (f ? { ...f, fileKey: s.key, fileName: file.name.slice(0, 200) } : f));
    } finally { setUploading(false); }
  };
  const save = () => form && start(async () => {
    const r = await savePortfolioItem(form);
    setMsg(r.ok ? { ok: true, text: form.id ? "Saved. If it was verified, the institution verifies it again." : "Added." } : { ok: false, text: r.error });
    if (r.ok) { setForm(null); router.refresh(); }
  });
  const run = (f: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) => start(async () => { const r = await f(); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });

  return (
    <div className="space-y-4">
      <Note>Choose who sees each item: only you{higherEd ? "" : " and your parents"}, the institution (your teachers and the office), or also anyone you send a share link to. Teachers can mark an item verified; changing it later removes the mark.</Note>
      {!form && <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => setForm(blank(studentId))}>Add to portfolio</Button></div>}
      {form && (
        <Card>
          <CardHeader title={form.id ? "Change item" : "Add to portfolio"} />
          <CardBody className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block"><span className="t-label mb-1.5 block">Section</span>
                <Select value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })}>{SECTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></label>
              <label className="block sm:col-span-2"><span className="t-label mb-1.5 block">Title</span><Input value={form.title} maxLength={160} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Science fair robot" /></label>
              <label className="block"><span className="t-label mb-1.5 block">Organisation</span><Input value={form.organisation} maxLength={160} onChange={(e) => setForm({ ...form, organisation: e.target.value })} placeholder="Where or with whom" /></label>
              <label className="block"><span className="t-label mb-1.5 block">From</span><Input type="date" value={form.startedOn} onChange={(e) => setForm({ ...form, startedOn: e.target.value })} /></label>
              <label className="block"><span className="t-label mb-1.5 block">To</span><Input type="date" value={form.endedOn} onChange={(e) => setForm({ ...form, endedOn: e.target.value })} /></label>
            </div>
            <label className="block"><span className="t-label mb-1.5 block">What you did</span><Textarea value={form.description} maxLength={2000} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block"><span className="t-label mb-1.5 block">Web link</span><Input value={form.linkUrl} onChange={(e) => setForm({ ...form, linkUrl: e.target.value })} placeholder="https://" /></label>
              <div>
                <span className="t-label mb-1.5 block">Proof (PDF or photo, up to 10 MB)</span>
                {form.fileKey ? <div className="flex items-center gap-2 text-[13px]"><span className="truncate">{form.fileName ?? "File attached"}</span><Button size="sm" variant="ghost" onClick={() => setForm({ ...form, fileKey: null, fileName: null })}>Remove</Button></div>
                  : <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploading} className="text-[13px]" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />}
                {uploading && <p className="text-[12px] text-muted">Uploading</p>}
              </div>
              <label className="block"><span className="t-label mb-1.5 block">Who sees it</span>
                <Select value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })}>
                  <option value="private">{higherEd ? "Only me" : "Only me and my parents"}</option><option value="institution">Institution</option><option value="shared">Institution and share links</option>
                </Select></label>
            </div>
            <div className="flex gap-2">
              <Button size="sm" disabled={pending || uploading} onClick={save}>{form.id ? "Save" : "Add"}</Button>
              <Button size="sm" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
            </div>
          </CardBody>
        </Card>
      )}
      {msg && <p className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}

      <PortfolioView items={view} showVisibility empty="Your portfolio is empty. Add projects, certificates, achievements, clubs, internships, publications and skills."
        fileSlot={(it) => <FileLink itemId={it.id} name={it.file_name} />}
        actionSlot={(it) => {
          const full = items.find((x) => x.id === it.id)!;
          return (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="subtle" onClick={() => edit(full)}>Change</Button>
              <Select className="h-8 w-56" value={full.visibility} disabled={pending} onChange={(e) => run(() => setVisibility([full.id], e.target.value as PortfolioItem["visibility"]))}>
                {Object.entries(VIS).map(([k, l]) => <option key={k} value={k}>{k === "private" && !higherEd ? "Only me and my parents" : l}</option>)}
              </Select>
              <RemoveButton onRemove={() => run(() => deletePortfolioItem(full.id))} pending={pending} />
              {full.verified_at && full.verify_note && <span className="text-[12px] text-muted">Note: {full.verify_note}</span>}
            </div>
          );
        }} />

      <ShareLinks studentId={studentId} shares={shares} shareBase={shareBase} sharedCount={items.filter((i) => i.visibility === "shared").length} />
    </div>
  );
}

function RemoveButton({ onRemove, pending }: { onRemove: () => void; pending: boolean }) {
  const [sure, setSure] = useState(false);
  return sure ? (
    <span className="flex items-center gap-1 text-[13px]">Remove it?
      <Button size="sm" variant="ghost" className="text-down" disabled={pending} onClick={() => { setSure(false); onRemove(); }}>Remove</Button>
      <Button size="sm" variant="ghost" onClick={() => setSure(false)}>Keep</Button></span>
  ) : <Button size="sm" variant="ghost" className="text-down" onClick={() => setSure(true)}>Remove</Button>;
}

function ShareLinks({ studentId, shares, shareBase, sharedCount }: { studentId: number; shares: Share[]; shareBase: string; sharedCount: number }) {
  const router = useRouter();
  const [days, setDays] = useState("14");
  const [label, setLabel] = useState("");
  const [made, setMade] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [now] = useState(() => new Date().toISOString());
  const live = shares.filter((s) => !s.revoked_at && s.expires_at > now);
  return (
    <Card>
      <CardHeader title="Share links" />
      <CardBody className="space-y-3 text-[13.5px]">
        <p className="text-ink-500">A link shows only items set to &quot;Shared by link&quot; ({sharedCount} now), with their verified marks, to anyone who has it, until it expires. No sign-in is needed.</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="block"><span className="t-label mb-1.5 block">For</span><Input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="Scholarship application" /></label>
          <label className="block w-32"><span className="t-label mb-1.5 block">Lasts (days)</span>
            <Select value={days} onChange={(e) => setDays(e.target.value)}>{["1", "7", "14", "30", "60", "90"].map((d) => <option key={d} value={d}>{d}</option>)}</Select></label>
          <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await createShare(studentId, Number(days), label); if (r.ok) { setMade(`${shareBase}${r.token}`); setLabel(""); setMsg(null); router.refresh(); } else setMsg({ ok: false, text: r.error }); })}>Make a link</Button>
        </div>
        {made && <div className="flex flex-wrap items-center gap-2 rounded-md bg-[#e8f0fe] px-3 py-2"><code className="break-all text-[12px]">{made}</code>
          <Button size="sm" variant="subtle" onClick={() => { void navigator.clipboard?.writeText(made); setMsg({ ok: true, text: "Link copied." }); }}>Copy</Button></div>}
        {live.length > 0 && (
          <table className="w-full"><tbody>
            {live.map((s) => (
              <tr key={s.id} className="border-t border-hair">
                <td className="py-2 pr-3">{s.label ?? "Link"}</td>
                <td className="py-2 pr-3 text-ink-500">until {day(s.expires_at)}</td>
                <td className="py-2 pr-3 text-ink-500 tabular-nums">{s.views} view{s.views === 1 ? "" : "s"}</td>
                <td className="py-2 text-right">
                  <Button size="sm" variant="ghost" onClick={() => { void navigator.clipboard?.writeText(`${shareBase}${s.token}`); setMsg({ ok: true, text: "Link copied." }); }}>Copy</Button>
                  <Button size="sm" variant="ghost" className="text-down" disabled={pending} onClick={() => start(async () => { const r = await revokeShare(s.id); setMsg(r.ok ? { ok: true, text: r.message ?? "Withdrawn." } : { ok: false, text: r.error }); if (r.ok) router.refresh(); })}>Withdraw</Button>
                </td>
              </tr>
            ))}
          </tbody></table>
        )}
        {msg && <p className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
      </CardBody>
    </Card>
  );
}
