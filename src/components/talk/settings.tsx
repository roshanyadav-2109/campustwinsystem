"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { talkSettings, saveSettings, saveCategory, findPeople, setModerator, checkHost, type Settings } from "@/lib/talk-live";
import { Note, type Msg } from "@/components/talk/talk";
import { AskButton } from "@/components/student/ask-button";

// Settings → TALK (the institution's admins; at a university, its central admins).
export function TalkSettingsCard() {
  const [s, setS] = useState<Settings | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const r = await talkSettings();
    if (r.ok) { setS(r.data); setErr(null); } else setErr(r.error);
  }, []);
  useEffect(() => { let live = true; (async () => { if (live) await reload(); })(); return () => { live = false; }; }, [reload]);
  if (err) return <p className="text-[14px] text-ink-500">{err}</p>;
  if (!s) return <p className="text-[13px] text-ink-500">Loading...</p>;
  return (
    <div className="space-y-5">
      <General s={s} onSaved={reload} />
      <Categories s={s} onSaved={reload} />
      <Moderators s={s} onSaved={reload} />
    </div>
  );
}

function General({ s, onSaved }: { s: Settings; onSaved: () => Promise<void> }) {
  const router = useRouter();
  const [name, setName] = useState(s.space.name);
  const [description, setDescription] = useState(s.space.description);
  const [color, setColor] = useState(s.space.color ?? "");
  const [students, setStudents] = useState(s.space.students_on);
  const [staff, setStaff] = useState(s.space.staff_on);
  const [host, setHost] = useState(s.space.host ?? "");
  const [hostNote, setHostNote] = useState<string | null>(null);
  const [hours, setHours] = useState(String(s.space.edit_hours ?? 24));
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setMsg(null);
    const r = await saveSettings({ name, description, color, students, staff, host: host.trim().toLowerCase(), editHours: Number(hours) || 0 });
    setBusy(false);
    const moved = r.ok && host.trim() && host.trim() !== s.space.host;
    setMsg(r.ok ? { ok: true, text: moved ? `Saved. TALK's new address works within a minute: https://${host.trim()}.campustwin.org` : "Saved." } : { ok: false, text: r.error });
    if (r.ok) { await onSaved(); router.refresh(); }
  };
  return (
    <Card>
      <CardHeader title="Name and who takes part" />
      <CardBody className="space-y-3 pt-3 text-[14px]">
        <label className="block"><span className="text-[13px] font-medium text-ink-700">Name</span>
          <Input required className="mt-1 h-9 max-w-xs" aria-label="TALK name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <span className="mt-1 block text-[12px] text-ink-500">Shown in the menu and at the top of the forum. Suggested: {s.space.default_name}</span>
        </label>
        <label className="block"><span className="text-[13px] font-medium text-ink-700">Address</span>
          <span className="mt-1 flex items-center gap-1 text-[14px]">
            <span className="text-ink-500">https://</span>
            <Input className="h-9 w-56" aria-label="TALK address" value={host} maxLength={40}
              onChange={(e) => { setHost(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")); setHostNote(null); }}
              onBlur={async () => { const h = host.trim(); if (!h || h === s.space.host) return; const r = await checkHost(h); setHostNote(r.ok ? (r.data ?? "Free to use.") : r.error); }} />
            <span className="text-ink-500">.campustwin.org</span>
          </span>
          <span className="mt-1 block text-[12px] text-ink-500">{hostNote ?? "TALK's own address. Starting with \"talk\" keeps it easy to recognise, for example talksnu."}</span>
        </label>
        <label className="block"><span className="text-[13px] font-medium text-ink-700">Edit window</span>
          <span className="mt-1 flex items-center gap-2 text-[14px]">
            <Input className="h-9 w-24" type="number" min={0} max={720} aria-label="Edit window in hours" value={hours} onChange={(e) => setHours(e.target.value)} />
            <span className="text-ink-500">hours after posting, writers can edit their posts (moderators always can)</span>
          </span>
        </label>
        <label className="block"><span className="text-[13px] font-medium text-ink-700">Description (optional)</span>
          <Input className="mt-1 h-9" value={description} maxLength={300} placeholder="What the forum is for, in one line" onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="block"><span className="text-[13px] font-medium text-ink-700">Banner colour (optional)</span>
          <span className="mt-1 flex items-center gap-2">
            <input type="color" aria-label="Pick a colour" value={/^#[0-9A-Fa-f]{6}$/.test(color) ? color : "#2a5ee0"} onChange={(e) => setColor(e.target.value)} />
            <Input className="h-9 w-32" value={color} placeholder="#2a5ee0" onChange={(e) => setColor(e.target.value)} />
            {color && <button type="button" className="text-[12px] text-[#2a5ee0] hover:underline" onClick={() => setColor("")}>Use the brand colour</button>}
          </span>
        </label>
        <div className="space-y-1">
          <span className="text-[13px] font-medium text-ink-700">Who takes part</span>
          <label className="flex items-center gap-2"><input type="checkbox" checked={students} onChange={(e) => setStudents(e.target.checked)} />Students</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={staff} onChange={(e) => setStaff(e.target.checked)} />Staff</label>
          <span className="block text-[12px] text-ink-500">Moderators can always take part. Parents are not part of the forum.{s.space.university ? " Every campus of the university shares this one forum." : ""}</span>
        </div>
        <div className="flex items-center gap-2"><Button size="sm" disabled={busy} onClick={save}>Save</Button><Note m={msg} /></div>
      </CardBody>
    </Card>
  );
}

function Categories({ s, onSaved }: { s: Settings; onSaved: () => Promise<void> }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");
  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setBusy(true); setMsg(null);
    const r = await fn();
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error ?? "Failed." });
    if (r.ok) await onSaved();
    return r.ok;
  };
  return (
    <Card>
      <CardHeader title="Categories" action={<Note m={msg} />} />
      <CardBody className="p-0">
        <table className="w-full text-[13px]">
          <thead><tr className="text-left text-[12px] text-ink-500"><th className="px-4 py-2 font-medium">Name <span className="text-cx-bad">*</span></th><th className="px-2 py-2 font-medium">Order</th>
            <th className="px-2 py-2 font-medium">Staff and moderators post only</th><th className="px-2 py-2 font-medium">Takes an accepted answer</th><th className="px-2 py-2 font-medium">Threads</th><th className="px-2 py-2" /></tr></thead>
          <tbody>{s.categories.map((c) => <CategoryRow key={c.id} c={c} busy={busy} run={run} />)}</tbody>
        </table>
        <div className="flex items-center gap-2 border-t border-hair px-4 py-3">
          <Input required className="h-9 w-64 text-[13px]" aria-label="New category" placeholder="New category *" value={newName} maxLength={40} onChange={(e) => setNewName(e.target.value)} />
          <Button size="sm" disabled={busy || newName.trim().length < 2} onClick={async () => {
            if (await run(() => saveCategory({ id: null, name: newName, sort: (s.categories.at(-1)?.sort ?? 100) + 10, staffOnly: false, answers: false, archived: false }), "Category added.")) setNewName("");
          }}>Add</Button>
        </div>
      </CardBody>
    </Card>
  );
}

function CategoryRow({ c, busy, run }: { c: Settings["categories"][number]; busy: boolean; run: (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => Promise<boolean> }) {
  const [name, setName] = useState(c.name);
  const [sort, setSort] = useState(String(c.sort));
  const [staffOnly, setStaffOnly] = useState(c.staff_only);
  const [answers, setAnswers] = useState(c.answers);
  const save = (archived: boolean, done: string) => run(() => saveCategory({ id: c.id, name, sort: Number(sort) || 100, staffOnly, answers, archived }), done);
  return (
    <tr className={`border-t border-hair ${c.archived ? "text-ink-500" : ""}`}>
      <td className="px-4 py-1.5"><Input className="h-8 w-56 text-[13px]" aria-label="Category name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />{c.archived && <span className="ml-2 text-[12px]">closed</span>}</td>
      <td className="px-2 py-1.5"><Input className="h-8 w-16 text-[13px]" aria-label="Order" value={sort} onChange={(e) => setSort(e.target.value.replace(/[^\d]/g, "").slice(0, 4))} /></td>
      <td className="px-2 py-1.5"><input type="checkbox" aria-label="Staff and moderators post only" checked={staffOnly} onChange={(e) => setStaffOnly(e.target.checked)} /></td>
      <td className="px-2 py-1.5"><input type="checkbox" aria-label="Takes an accepted answer" checked={answers} onChange={(e) => setAnswers(e.target.checked)} /></td>
      <td className="px-2 py-1.5 tabular">{c.threads}</td>
      <td className="whitespace-nowrap px-2 py-1.5">
        <Button size="sm" variant="subtle" disabled={busy} onClick={() => save(c.archived, "Saved.")}>Save</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => save(!c.archived, c.archived ? "Opened again." : "Closed: no new threads; old ones stay.")}>{c.archived ? "Open again" : "Close"}</Button>
      </td>
    </tr>
  );
}

function Moderators({ s, onSaved }: { s: Settings; onSaved: () => Promise<void> }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ kind: "staff" | "student"; id: number; name: string; home: string; detail: string | null }[]>([]);
  const [campus, setCampus] = useState<string>("");
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const search = async () => {
    setMsg(null);
    const r = await findPeople(q);
    if (r.ok) setFound(r.data ?? []); else setMsg({ ok: false, text: r.error });
  };
  const change = async (kind: "staff" | "student", id: number, on: boolean, scope: number | null) => {
    setBusy(true); setMsg(null);
    const r = await setModerator(kind, id, scope, on);
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: on ? "Made a moderator." : "No longer a moderator." } : { ok: false, text: r.error });
    if (r.ok) await onSaved();
  };
  return (
    <Card>
      <CardHeader title="Moderators" action={<Note m={msg} />} />
      <CardBody className="space-y-3 pt-3 text-[13px]">
        <p className="text-[12.5px] text-ink-500">The principal, office and heads (Dean, HoD and the like) moderate {s.space.university ? "their own campus; university-wide positions and central admins moderate every campus" : "the forum"} already. Name more people here: staff or students.</p>
        {s.moderators.length > 0 && (
          <ul className="divide-y divide-hair rounded-sm border border-hair">
            {s.moderators.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                <span className="font-medium">{m.name}</span>
                <span className="text-ink-500">{m.kind === "staff" ? "Staff" : "Student"}{m.home ? `, ${m.home}` : ""}{s.space.university ? ` · moderates ${m.scope}` : ""}</span>
                <AskButton size={28} kind="danger" icon="trash" label="Remove" name={`Remove ${m.name} as moderator`} ask={`Remove ${m.name} as moderator?`} disabled={busy} act={() => setModerator(m.kind, m.person_id, null, false)} after={() => { setMsg({ ok: true, text: "No longer a moderator." }); void onSaved(); }} />
              </li>
            ))}
          </ul>
        )}
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
          <Input className="h-9 w-64" aria-label="Find a person" placeholder="Name or admission number" value={q} onChange={(e) => setQ(e.target.value)} />
          {s.space.university && (
            <Select className="h-9 text-[13px]" aria-label="Moderates" value={campus} onChange={(e) => setCampus(e.target.value)}>
              <option value="">Every campus</option>
              {s.campuses.map((c) => <option key={c.id} value={c.id}>{c.name} only</option>)}
            </Select>
          )}
          <Button size="sm" variant="subtle" type="submit" disabled={q.trim().length < 2}>Find</Button>
        </form>
        {found.length > 0 && (
          <ul className="divide-y divide-hair rounded-sm border border-hair">
            {found.map((p) => (
              <li key={`${p.kind}-${p.id}`} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                <span className="font-medium">{p.name}</span>
                <span className="text-ink-500">{p.kind === "staff" ? "Staff" : "Student"}{p.detail ? ` (${p.detail})` : ""}, {p.home}</span>
                <Button size="sm" variant="subtle" disabled={busy} onClick={() => change(p.kind, p.id, true, campus ? Number(campus) : null)}>Make moderator</Button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
