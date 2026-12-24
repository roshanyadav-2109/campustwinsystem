"use client";
// The portfolio as the student keeps it, and as a parent reads it: one table, an item with its proof in the side panel, and
// adding, changing and sharing in the same panel. Staff read the same table and verify in the panel. The print view and a shared link keep portfolio-view.tsx.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Btn, Note, PageHead } from "@/ui/parts";
import { Checkbox, Choices, ConfirmDialog, Sign, StateButton } from "@/ui/kit";
import { FactBlocks, Facts, None, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { day } from "@/components/graduation/bits";
import { SECTIONS, period } from "./portfolio-view";
import { VerifyControl } from "./portfolio-controls";
import { createShare, deletePortfolioItem, portfolioFileLink, revokeShare, savePortfolioItem, setVisibility, signPortfolioFile, type PortfolioItem } from "@/app/dashboard/portfolio/actions";
import { setAlumniShare } from "@/app/dashboard/settings/linked/people-actions";

export type Share = { id: number; token: string; label: string | null; expires_at: string; revoked_at: string | null; views: number };
type Said = { ok: boolean; text: string } | null;
const SECTION = Object.fromEntries(SECTIONS) as Record<string, string>;
const see = (v: string, higherEd: boolean) => (v === "private" ? (higherEd ? "Only me" : "Only me and my parents") : v === "shared" ? "Institution and share links" : "Institution");
const seers = (higherEd: boolean) => ["private", "institution", "shared"].map((value) => ({ value, label: see(value, higherEd) }));

export function StudentPortfolio({ studentId, items, shares, shareBase, higherEd, alumni }: {
  studentId: number; items: PortfolioItem[]; shares: Share[]; shareBase: string; higherEd: boolean; alumni: { email: boolean; phone: boolean } | null;
}) {
  const shared = items.filter((i) => i.visibility === "shared").length;
  return (
    <div>
      <PageHead title="My portfolio">
        <Btn icon="printer" href={`/dashboard/portfolio/print?student=${studentId}`}>Print view</Btn>
        <PanelButton label="Share" kind="secondary" icon="arrow-square-out">
          <div className="space-y-8"><ShareLinks studentId={studentId} shares={shares} shareBase={shareBase} sharedCount={shared} />{alumni && <Alumni {...alumni} />}</div>
        </PanelButton>
        <PanelButton label="Add to portfolio" icon="plus"><ItemForm studentId={studentId} higherEd={higherEd} /></PanelButton>
      </PageHead>
      {items.length > 0 && <FactBlocks facts={[["In the portfolio", items.length], ["Verified by the institution", items.filter((i) => i.verified_at).length], ["On share links", shared]]} />}
      <Items items={items} higherEd={higherEd} own none="Your portfolio is empty. Add your first project, certificate, club, internship or skill." />
    </div>
  );
}

/** own: the student, who may change the items; verify: staff, who check them; otherwise the parent, who reads them. */
export function Items({ items, higherEd, own, verify, none }: { items: PortfolioItem[]; higherEd: boolean; own?: boolean; verify?: boolean; none: string }) {
  const used = SECTIONS.filter(([k]) => items.some((i) => i.section === k));
  const sorted = used.flatMap(([k]) => items.filter((i) => i.section === k));
  const mark = (i: PortfolioItem) => i.verified_at && <span className="kc-word"><Sign kind="ok" size={18} />Verified</span>;
  return (
    <Records label="Portfolio" none={none} search={items.length > 10 ? "Title or organisation" : undefined}
      columns={[{ label: "Section", width: "16%" }, { label: "Title" }, { label: "Organisation", width: "20%", wide: true }, { label: "When", width: "18%" }, ...(own ? [{ label: "Who sees it", width: "15%" }] : []), { label: "Verified", width: "11%" }]}
      filters={used.length > 1 ? [{ key: "section", label: "Section", options: [{ value: "", label: "All" }, ...used.map(([value, label]) => ({ value, label }))] }] : []}
      rows={sorted.map((i) => ({
        id: i.id, name: i.title, group: i.section, tags: { section: i.section }, find: i.organisation ?? "",
        cells: [SECTION[i.section] ?? i.section, i.title, i.organisation ?? "", period(i.started_on, i.ended_on), ...(own ? [see(i.visibility, higherEd)] : []), <span key="v">{mark(i)}</span>],
        body: <OneItem i={i} higherEd={higherEd} own={own} verify={verify} />,
      }))} />
  );
}

function OneItem({ i, higherEd, own, verify }: { i: PortfolioItem; higherEd: boolean; own?: boolean; verify?: boolean }) {
  const router = useRouter();
  const close = useClosePanel();
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<Said>(null);
  const [busy, start] = useTransition();
  if (editing) return <ItemForm studentId={i.student_id} higherEd={higherEd} item={i} onSaved={(text) => { setEditing(false); setMsg({ ok: true, text }); }} onCancel={() => setEditing(false)} />;
  return (
    <>
      <Facts facts={[["Section", SECTION[i.section] ?? i.section], ["Organisation", i.organisation], ["When", period(i.started_on, i.ended_on)], ["Verified", i.verified_at ? (i.verify_note ? `Yes. ${i.verify_note}` : "By the institution") : "Not yet"]]} />
      {i.description && <p className="whitespace-pre-line text-[14px] leading-[22px] text-ink-900">{i.description}</p>}
      {(i.link_url || i.file_key) && (
        <div className="flex flex-wrap gap-2">
          {i.file_key && <Btn icon="file-text" disabled={busy} onClick={() => start(async () => { const r = await portfolioFileLink(i.id); if (r.ok) window.open(r.url, "_blank", "noopener"); else setMsg({ ok: false, text: r.error }); })}>{i.file_name ? `Open ${i.file_name}` : "Open the file"}</Btn>}
          {i.link_url && <a href={i.link_url} target="_blank" rel="noopener noreferrer nofollow" className="kc-btn kc-btn-subtle kc-btn-md">Open the link</a>}
        </div>
      )}
      {own && (
        <>
          <Field label="Who sees it">
            <Choices label="Who sees it" options={seers(higherEd)} value={i.visibility} disabled={busy}
              onChange={(v) => start(async () => { const r = await setVisibility([i.id], v[0] as PortfolioItem["visibility"]); setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error }); if (r.ok) router.refresh(); })} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Btn icon="pencil-simple" onClick={() => { setMsg(null); setEditing(true); }}>Change</Btn>
            <Btn kind="danger" icon="trash" onClick={() => setAsking(true)}>Remove</Btn>
          </div>
          <ConfirmDialog open={asking} title={`Remove ${i.title}?`} confirm="Remove" busy={busy} error={msg && !msg.ok ? msg.text : null} onClose={() => { setAsking(false); setMsg(null); }}
            onConfirm={() => start(async () => { const r = await deletePortfolioItem(i.id); if (r.ok) { setAsking(false); router.refresh(); close(); } else setMsg({ ok: false, text: r.error }); })} />
        </>
      )}
      {verify && i.visibility !== "private" && <VerifyControl itemId={i.id} verified={!!i.verified_at} />}
      {msg && !asking && <Note ok={msg.ok}>{msg.text}</Note>}
    </>
  );
}

const start0 = (i?: PortfolioItem) => ({
  section: i?.section ?? "project", title: i?.title ?? "", organisation: i?.organisation ?? "", startedOn: i?.started_on ?? "", endedOn: i?.ended_on ?? "", description: i?.description ?? "",
  linkUrl: i?.link_url ?? "", fileKey: i?.file_key ?? (null as string | null), fileName: i?.file_name ?? (null as string | null), visibility: (i?.visibility ?? "institution") as string,
});

function ItemForm({ studentId, higherEd, item, onSaved, onCancel }: { studentId: number; higherEd: boolean; item?: PortfolioItem; onSaved?: (text: string) => void; onCancel?: () => void }) {
  const router = useRouter();
  const [f, setF] = useState(() => start0(item));
  const [msg, setMsg] = useState<Said>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, start] = useTransition();
  const set = (x: Partial<typeof f>) => { setF((c) => ({ ...c, ...x })); setMsg(null); };
  const upload = async (file: File) => {
    setUploading(true); setMsg(null);
    try {
      const s = await signPortfolioFile(studentId, file.type, file.size);
      if (!s.ok) { setMsg({ ok: false, text: s.error }); return; }
      const put = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!put.ok) { setMsg({ ok: false, text: "The upload did not finish. Try again." }); return; }
      setF((c) => ({ ...c, fileKey: s.key, fileName: file.name.slice(0, 200) }));
    } catch { setMsg({ ok: false, text: "The upload did not finish. Try again." }); } finally { setUploading(false); }
  };
  const save = () => start(async () => {
    const r = await savePortfolioItem({ id: item?.id ?? null, studentId, ...f });
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    router.refresh();
    if (onSaved) onSaved("Saved. If it was verified, the institution verifies it again.");
    else { setF(start0()); setMsg({ ok: true, text: "Added. You can add another." }); }
  });
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Field label="Section" htmlFor="pf-section"><Select id="pf-section" required value={f.section} onChange={(e) => set({ section: e.target.value })}>{SECTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Title" htmlFor="pf-title"><Input id="pf-title" required maxLength={160} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Science fair robot" /></Field>
      <Field label="Organisation" htmlFor="pf-org"><Input id="pf-org" maxLength={160} value={f.organisation} onChange={(e) => set({ organisation: e.target.value })} placeholder="Where or with whom" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From" htmlFor="pf-from"><Input id="pf-from" type="date" value={f.startedOn} onChange={(e) => set({ startedOn: e.target.value })} /></Field>
        <Field label="To" htmlFor="pf-to"><Input id="pf-to" type="date" value={f.endedOn} onChange={(e) => set({ endedOn: e.target.value })} /></Field>
      </div>
      <Field label="What you did" htmlFor="pf-what"><Textarea id="pf-what" rows={4} maxLength={2000} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
      <Field label="Proof" htmlFor="pf-file" hint={f.fileKey ? undefined : "PDF or photo, up to 10 MB"}>
        {f.fileKey ? <div className="flex items-center gap-2 text-[14px] text-ink-900"><span className="min-w-0 truncate">{f.fileName ?? "File attached"}</span><Btn size={28} onClick={() => set({ fileKey: null, fileName: null })}>Remove</Btn></div>
          : <input id="pf-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploading} className="block w-full text-[14px]" onChange={(e) => { const x = e.target.files?.[0]; if (x) void upload(x); }} />}
      </Field>
      {uploading && <p role="status" className="text-[14px] text-ink-900">Uploading</p>}
      <Field label="Web link" htmlFor="pf-link"><Input id="pf-link" value={f.linkUrl} onChange={(e) => set({ linkUrl: e.target.value })} placeholder="https://" /></Field>
      <Field label="Who sees it"><Choices label="Who sees it" options={seers(higherEd)} value={f.visibility} onChange={(v) => set({ visibility: v[0] })} /></Field>
      <div className="flex flex-wrap gap-2">
        <StateButton type="submit" state={busy ? "working" : "ready"} ready={item ? "Save" : "Add"} working="Saving" done="Saved" disabled={uploading} />
        {onCancel && <Btn onClick={onCancel}>Cancel</Btn>}
      </div>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </form>
  );
}

function ShareLinks({ studentId, shares, shareBase, sharedCount }: { studentId: number; shares: Share[]; shareBase: string; sharedCount: number }) {
  const router = useRouter();
  const [days, setDays] = useState("14");
  const [label, setLabel] = useState("");
  const [made, setMade] = useState<string | null>(null);
  const [msg, setMsg] = useState<Said>(null);
  const [busy, start] = useTransition();
  const [now] = useState(() => new Date().toISOString());
  const live = shares.filter((s) => !s.revoked_at && s.expires_at > now);
  const copy = (link: string) => { void navigator.clipboard?.writeText(link).then(() => setMsg({ ok: true, text: "Link copied." }), () => setMsg({ ok: false, text: "The link could not be copied." })); };
  return (
    <section className="space-y-5">
      <p className="text-[14px] text-ink-900">Anyone with the link sees the items you set to &quot;Institution and share links&quot;, {sharedCount} now, until it expires. They do not sign in.</p>
      <Field label="Who it is for" htmlFor="pf-for"><Input id="pf-for" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Scholarship application" /></Field>
      <Field label="Lasts, in days" htmlFor="pf-days"><Select id="pf-days" required className="w-28" value={days} onChange={(e) => setDays(e.target.value)}>{["1", "7", "14", "30", "60", "90"].map((d) => <option key={d}>{d}</option>)}</Select></Field>
      <Btn kind="primary" disabled={busy} onClick={() => start(async () => { const r = await createShare(studentId, Number(days), label); if (r.ok) { setMade(`${shareBase}${r.token}`); setLabel(""); setMsg(null); router.refresh(); } else setMsg({ ok: false, text: r.error }); })}>Make a link</Btn>
      {made && <div className="space-y-2 rounded-[8px] bg-panel px-4 py-3 text-[14px] text-ink-900"><p className="break-all">{made}</p><Btn size={28} className="bg-white!" onClick={() => copy(made)}>Copy</Btn></div>}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      {live.length > 0 && (
        <div>
          <h3 className="t-h3 mb-2 text-ink-900">Links that work now</h3>
          <ul className="space-y-2">
            {live.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-[8px] bg-panel px-4 py-3 text-[14px] text-ink-900">
                <span className="mr-auto"><b className="block font-semibold">{s.label ?? "Link"}</b>Until {day(s.expires_at)}, seen {s.views} {s.views === 1 ? "time" : "times"}</span>
                <Btn size={28} className="bg-white!" onClick={() => copy(`${shareBase}${s.token}`)}>Copy</Btn>
                <Btn size={28} kind="danger" disabled={busy} onClick={() => start(async () => { const r = await revokeShare(s.id); setMsg(r.ok ? { ok: true, text: r.message ?? "Withdrawn." } : { ok: false, text: r.error }); if (r.ok) router.refresh(); })}>Withdraw</Btn>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// The student's own choice (0574): when they graduate, their name, programme and batch go to the institution's alumni association.
// Email and phone go only if they tick them here.
function Alumni({ email, phone }: { email: boolean; phone: boolean }) {
  const [e, setE] = useState(email);
  const [p, setP] = useState(phone);
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<Said>(null);
  return (
    <section className="space-y-3">
      <h3 className="t-h3 text-ink-900">Alumni association</h3>
      <p className="text-[14px] text-ink-900">When you graduate, it gets your name, programme and batch. Tick what else it may have, so it can reach you.</p>
      <div className="flex flex-col"><Checkbox label="My email" checked={e} onChange={(x) => { setE(x.target.checked); setMsg(null); }} /><Checkbox label="My phone number" checked={p} onChange={(x) => { setP(x.target.checked); setMsg(null); }} /></div>
      <Btn disabled={busy || (e === email && p === phone && !msg)} onClick={() => start(async () => { const r = await setAlumniShare(e, p); setMsg({ ok: r.ok, text: r.ok ? r.message ?? "Saved." : r.error }); })}>Save</Btn>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </section>
  );
}

export const NoChild = () => <None>No child is linked to your account.</None>;
