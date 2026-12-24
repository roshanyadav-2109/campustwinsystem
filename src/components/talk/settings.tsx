"use client";
// Settings, TALK (the institution's admins; at a university, its central admins): the forum's name and address and who takes part,
// its categories, and the people who look after it.
import { useCallback, useEffect, useState } from "react";
import { Btn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { Checkbox } from "@/ui/kit";
import { AskButton } from "@/components/student/ask-button";
import { Facts, None, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { Line, Notice, State, useAct } from "@/components/student/records";
import { FormGroup, LiveSwitch, PanelForm, Problem, SaveBar, SettingRow, SettingRows, SettingsHead, useDraft, Views, Whole } from "@/components/settings/kit";
import { talkSettings, saveSettings, saveCategory, findPeople, setModerator, checkHost, type Settings } from "@/lib/talk-live";

type Act = ReturnType<typeof useAct>;
type Part = { s: Settings; act: Act; reload: () => Promise<void> };

export function TalkSettingsPage({ title }: { title: string }) {
  const act = useAct();
  const [s, setS] = useState<Settings | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const r = await talkSettings();
    if (r.ok) { setS(r.data); setErr(null); } else setErr(r.error);
  }, []);
  useEffect(() => { let live = true; (async () => { if (live) await reload(); })(); return () => { live = false; }; }, [reload]);
  return (
    <div>
      <SettingsHead title={title} />
      {err ? <Line bad>{err}</Line> : !s ? <p role="status">Loading</p> : (
        <Views label={title} items={[
          { id: "forum", label: "The forum", body: <General s={s} act={act} reload={reload} /> },
          { id: "categories", label: "Categories", body: <Categories s={s} act={act} reload={reload} /> },
          { id: "moderators", label: "Moderators", body: <Moderators s={s} act={act} reload={reload} /> },
        ]} />
      )}
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function General({ s, act, reload }: Part) {
  const p = s.space;
  const draft = useDraft({ name: p.name, description: p.description, color: p.color ?? "", host: p.host ?? "", hours: String(p.edit_hours ?? 24) });
  const [hostNote, setHostNote] = useState<string | null>(null);
  const v = draft.value;
  const send = (d: typeof v, who: { students: boolean; staff: boolean }) => saveSettings({ name: d.name, description: d.description, color: d.color, ...who, host: d.host.trim().toLowerCase(), editHours: Number(d.hours) || 0 });
  const now = { students: p.students_on, staff: p.staff_on };
  const moved = v.host.trim() && v.host.trim() !== p.host;
  const flip = (who: "students" | "staff") => async (on: boolean) => { const r = await send(draft.base, { ...now, [who]: on }); if (r.ok) await reload(); return r; };
  return (
    <>
      <SettingRows label="Who takes part">
        <SettingRow label="Students take part"><LiveSwitch checked={p.students_on} label="Students take part" save={flip("students")} askOff={{ title: "Close the forum to students?", text: "Students can no longer read or write there. Moderators still can.", confirm: "Turn off" }} /></SettingRow>
        <SettingRow label="Staff take part"><LiveSwitch checked={p.staff_on} label="Staff take part" save={flip("staff")} askOff={{ title: "Close the forum to staff?", text: "Staff can no longer read or write there. Moderators still can.", confirm: "Turn off" }} /></SettingRow>
        <p className="mt-2">Parents are never part of the forum.{p.university ? " Every campus of the university shares this one." : ""}</p>
      </SettingRows>
      <FormGroup title="Name and address">
        <Field label="Name" htmlFor="tk-name" hint={`Shown in the menu. Suggested: ${p.default_name}`}><Input id="tk-name" required value={v.name} maxLength={40} onChange={(e) => draft.set({ ...v, name: e.target.value })} /></Field>
        <Field label="Address" htmlFor="tk-host" hint={hostNote ?? `Opens at https://${v.host || "talksnu"}.campustwin.org`}>
          <Input id="tk-host" value={v.host} maxLength={40} placeholder="talksnu" onChange={(e) => { draft.set({ ...v, host: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") }); setHostNote(null); }}
            onBlur={async () => { const h = v.host.trim(); if (!h || h === p.host) return; const r = await checkHost(h); setHostNote(r.ok ? (r.data ?? "Free to use.") : r.error); }} />
        </Field>
        <Whole><Field label="What the forum is for" htmlFor="tk-desc" hint="One line."><Input id="tk-desc" value={v.description} maxLength={300} onChange={(e) => draft.set({ ...v, description: e.target.value })} /></Field></Whole>
      </FormGroup>
      <FormGroup title="Look and posts">
        <Field label="Colour at the top" htmlFor="tk-color" hint="Empty: the colour of your institution.">
          <span className="flex items-center gap-2"><input type="color" aria-label="Pick a colour" className="size-10 shrink-0" value={/^#[0-9A-Fa-f]{6}$/.test(v.color) ? v.color : "#2a5ee0"} onChange={(e) => draft.set({ ...v, color: e.target.value })} /><Input id="tk-color" value={v.color} placeholder="#2a5ee0" onChange={(e) => draft.set({ ...v, color: e.target.value })} /></span>
        </Field>
        <Field label="Hours in which a post can be edited" htmlFor="tk-hours" hint="By its writer. Moderators always can."><Input id="tk-hours" type="number" min={0} max={720} value={v.hours} onChange={(e) => draft.set({ ...v, hours: e.target.value })} /></Field>
      </FormGroup>
      <SaveBar changed={draft.changed} act={act} onUndo={draft.undo} onSave={() => act.run(() => send(v, now), () => { draft.keep(); void reload(); }, moved ? `Saved. The new address works within a minute: https://${v.host.trim()}.campustwin.org` : "Saved")} />
    </>
  );
}

function Categories({ s, act, reload }: Part) {
  return (
    <Records label="Categories" none="No categories yet." onOpen={() => act.setProblem(null)}
      right={<PanelButton label="Add a category" icon="plus"><CategoryForm act={act} reload={reload} next={(s.categories.at(-1)?.sort ?? 100) + 10} /></PanelButton>}
      columns={[{ label: "Category", width: "36%" }, { label: "Who posts" }, { label: "Has an accepted answer", align: "center", wide: true }, { label: "Posts", align: "right" }, { label: "Status" }]}
      rows={s.categories.map((c) => ({ id: c.id, name: c.name, cells: [c.name, c.staff_only ? "Staff and moderators" : "Everyone", c.answers ? <State key="a" kind="ok" word="Yes" /> : null, c.threads, c.archived ? "Closed" : "Open"], body: <CategoryForm c={c} act={act} reload={reload} next={c.sort} /> }))} />
  );
}
function CategoryForm({ c, act, reload, next }: { c?: Settings["categories"][number]; act: Act; reload: () => Promise<void>; next: number }) {
  const close = useClosePanel();
  const [f, setF] = useState({ name: c?.name ?? "", sort: String(next), staffOnly: c?.staff_only ?? false, answers: c?.answers ?? false });
  const save = (archived: boolean, words: string) => act.run(() => saveCategory({ id: c?.id ?? null, name: f.name, sort: Number(f.sort) || 100, staffOnly: f.staffOnly, answers: f.answers, archived }), () => { void reload(); close(); }, words);
  return (
    <PanelForm act={act} save={c ? "Save" : "Add"} ready={f.name.trim().length >= 2} onSave={() => save(c?.archived ?? false, c ? "Saved" : `${f.name.trim()} added`)}
      more={c && <Btn kind={c.archived ? "secondary" : "danger"} disabled={act.pending} onClick={() => save(!c.archived, c.archived ? `${c.name} is open again` : `${c.name} is closed. Old posts stay.`)}>{c.archived ? "Open again" : "Close to new posts"}</Btn>}>
      <Field label="Name" htmlFor="cat-name"><Input id="cat-name" required value={f.name} maxLength={40} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Place in the list" htmlFor="cat-sort" hint="Smaller numbers come first."><Input id="cat-sort" inputMode="numeric" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value.replace(/[^\d]/g, "").slice(0, 4) })} /></Field>
      <Checkbox className="flex" label="Only staff and moderators post here" checked={f.staffOnly} onChange={(e) => setF({ ...f, staffOnly: e.target.checked })} />
      <Checkbox className="flex" label="One reply can be marked as the answer" checked={f.answers} onChange={(e) => setF({ ...f, answers: e.target.checked })} />
    </PanelForm>
  );
}

function Moderators({ s, act, reload }: Part) {
  const uni = s.space.university;
  const kind = (k: "staff" | "student") => (k === "staff" ? "Staff" : "Student");
  return (
    <>
    <p className="mb-5">The principal, the office and heads look after {uni ? "their own campus already, and central admins every campus" : "the forum already"}. Name more people here.</p>
    <Records label="Moderators" none="Nobody else named." onOpen={() => act.setProblem(null)}
      right={<PanelButton label="Name a moderator" icon="plus"><FindModerator s={s} act={act} reload={reload} /></PanelButton>}
      columns={[{ label: "Name", width: "34%" }, { label: "Who" }, { label: "From" }, ...(uni ? [{ label: "Looks after" }] : [])]}
      rows={s.moderators.map((m) => ({
        id: m.id, name: m.name, cells: [m.name, kind(m.kind), m.home, ...(uni ? [m.scope] : [])], body: <><Facts facts={[["Who", kind(m.kind)], ["From", m.home], ["Looks after", uni ? m.scope : null]]} /><Problem act={act} className="mt-4" /></>,
        foot: <AskButton kind="danger" icon="trash" label="Remove" ask={`Remove ${m.name} as a moderator?`} confirm="Remove" disabled={act.pending} act={() => setModerator(m.kind, m.person_id, null, false)}
          after={() => { act.setSaid({ ok: true, text: `${m.name} is no longer a moderator` }); void reload(); }} />,
      }))} />
    </>
  );
}
function FindModerator({ s, act, reload }: Part) {
  const close = useClosePanel();
  const [q, setQ] = useState("");
  const [campus, setCampus] = useState("");
  const [found, setFound] = useState<{ kind: "staff" | "student"; id: number; name: string; home: string; detail: string | null }[] | null>(null);
  return (
    <div className="space-y-6">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); act.make(async () => { const r = await findPeople(q); if (!r.ok) return r.error; setFound(r.data ?? []); }); }}>
        {s.space.university && <Field label="Looks after" htmlFor="mod-campus"><Select id="mod-campus" value={campus} onChange={(e) => setCampus(e.target.value)}><option value="">Every campus</option>{s.campuses.map((c) => <option key={c.id} value={c.id}>{c.name} only</option>)}</Select></Field>}
        <Field label="Staff or student" htmlFor="mod-q"><Input id="mod-q" required placeholder="Name or admission number" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Btn type="submit" icon="magnifying-glass" disabled={act.pending || q.trim().length < 2}>Find</Btn>
      </form>
      <Problem act={act} />
      {found && (found.length === 0 ? <None>Nobody found.</None> : (
        <ul className="grid gap-3">{found.map((p) => (
          <li key={`${p.kind}-${p.id}`} className="flex items-center gap-3"><span className="min-w-0 flex-1"><b className="block font-semibold">{p.name}</b>{p.kind === "staff" ? "Staff" : "Student"}{p.detail ? ` (${p.detail})` : ""}, {p.home}</span>
            <Btn size={28} disabled={act.pending} onClick={() => act.run(() => setModerator(p.kind, p.id, campus ? Number(campus) : null, true), () => { void reload(); close(); }, `${p.name} is now a moderator`)}>Choose</Btn></li>
        ))}</ul>
      ))}
    </div>
  );
}
