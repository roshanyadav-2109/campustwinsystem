"use client";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { day, Kpi, Note, StatusDot, Tabs } from "@/components/graduation/bits";
import {
  autoAllot, confirmGuides, createGroup, decideJoin, decideTopic, deleteReview, deleteTopic, joinGroup, leaveGroup, releaseMarks, saveOffering,
  saveReview, saveSchedule, saveTopic, sendMarks, setGuide, setGuides, type SlotInput,
} from "@/app/dashboard/projects/actions";
import { dateIn, localIn, localOut, Msg, useRun } from "./shared";
import { TOPIC_STATE, type Criterion, type GroupRow, type Offering, type ReviewRow } from "./types";

type Tab = "overview" | "groups" | "guides" | "reviews" | "settings";

const tone = (s: string) => (s === "Completed" || s === "Viva done" || s === "In progress" || s === "Report in" ? "ok" : s === "Topic returned" || s === "Needs guide" ? "bad" : "warn");

// ============================================================ staff workspace
export function OfferingWorkspace({ o, tab }: { o: Offering; tab: string }) {
  const mgr = o.me.manager;
  const tabs: (readonly [Tab, string])[] = [
    ...(mgr || o.me.reader ? [["overview", "Overview"] as const] : []),
    ["groups", "Groups"], ["guides", "Guides and topics"], ["reviews", "Reviews and marks"],
    ...(mgr ? [["settings", "Settings"] as const] : []),
  ];
  const first = tabs.some(([k]) => k === tab) ? (tab as Tab) : tabs[0][0];
  const [t, setT] = useState<Tab>(first);
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink-700">
        {o.course.credits} credits, {o.semester.year} {o.semester.kind} semester{o.department ? `, ${o.department.name}` : ""}
        {o.coordinator ? `, coordinator ${o.coordinator.name}` : ""}{o.status === "closed" ? ", closed" : ""}
      </p>
      <Tabs tabs={tabs} value={t} onChange={setT} />
      {t === "overview" && <Overview o={o} />}
      {t === "groups" && <Groups o={o} />}
      {t === "guides" && <GuidesTopics o={o} />}
      {t === "reviews" && <Reviews o={o} />}
      {t === "settings" && mgr && <SettingsForm o={o} />}
    </div>
  );
}

function Overview({ o }: { o: Offering }) {
  const { pending, msg, run } = useRun();
  const c = o.counts;
  if (!c) return null;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Students" value={c.eligible} hint={c.without_group ? `${c.without_group} not in a group` : "All in groups"} />
        <Kpi label="Groups" value={c.groups} hint={c.too_small ? `${c.too_small} below ${o.settings.min_size}` : undefined} />
        <Kpi label="Without a guide" value={c.without_guide} hint={c.guides_unconfirmed ? `${c.guides_unconfirmed} not confirmed` : undefined} />
        <Kpi label="Topics to approve" value={c.topics_pending} hint={c.no_topic ? `${c.no_topic} without a topic` : undefined} />
        <Kpi label="Reviews not marked" value={c.reviews_pending} hint="Held, marks missing" />
        <Kpi label="Late files" value={c.late_files} hint={c.missing_files ? `${c.missing_files} not handed in` : undefined} />
        <Kpi label="Over similarity limit" value={c.over_similarity} hint={`Limit ${o.settings.similarity_limit}%`} />
        <Kpi label="Join requests" value={c.requests} />
      </div>
      {o.me.manager && (o.without_group ?? []).length > 0 && (
        <Card>
          <CardHeader title="Students not in a group" />
          <CardBody>
            <p className="text-[13.5px] text-ink-700">{(o.without_group ?? []).map((s) => `${s.name} (${s.adm})`).join(", ")}</p>
          </CardBody>
        </Card>
      )}
      {o.me.manager && (o.requests ?? []).length > 0 && (
        <Card>
          <CardHeader title="Join requests" />
          <ul className="divide-y divide-hair">
            {(o.requests ?? []).map((r) => (
              <li key={`${r.group_id}-${r.student_id}`} className="flex flex-wrap items-center justify-between gap-3 px-6 py-2.5 text-[13.5px]">
                <span>{r.name} ({r.adm}) asks to join {o.groups.find((g) => g.id === r.group_id)?.name ?? "a group"}</span>
                <span className="flex gap-2">
                  <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => decideJoin(r.group_id, r.student_id, true))}>Add</Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => decideJoin(r.group_id, r.student_id, false))}>Decline</Button>
                </span>
              </li>
            ))}
          </ul>
          <div className="px-6 pb-3"><Msg msg={msg} /></div>
        </Card>
      )}
    </div>
  );
}

// ------------------------------------------------------------ groups
function Groups({ o }: { o: Offering }) {
  const mgr = o.me.manager;
  const { pending, msg, run } = useRun();
  const proposed = o.groups.filter((g) => g.guide_state === "proposed").length;
  return (
    <div className="space-y-4">
      {mgr && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => autoAllot(o.id))}>Allot guides by choice</Button>
          {o.me.hod && proposed > 0 && <Button size="sm" disabled={pending} onClick={() => run(() => confirmGuides(o.id, null))}>Confirm {proposed} guide{proposed === 1 ? "" : "s"}</Button>}
          {!o.me.hod && proposed > 0 && <span className="text-[13px] text-ink-500">{proposed} guide{proposed === 1 ? "" : "s"} waiting for the HoD to confirm</span>}
          <Msg msg={msg} />
        </div>
      )}
      <Card>
        <CardHeader title={mgr || o.me.reader ? "All groups" : "Your groups"} />
        {o.groups.length === 0 ? <CardBody><p className="text-[13.5px] text-ink-500">No groups yet.</p></CardBody> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13.5px]">
              <thead>
                <tr className="border-b border-hair text-left text-[12.5px] text-ink-500">
                  <th className="px-6 py-2 font-medium">Group</th><th className="px-3 py-2 font-medium">Title</th><th className="px-3 py-2 font-medium">Members</th>
                  <th className="px-3 py-2 font-medium">Guide</th><th className="px-3 py-2 font-medium">Where it stands</th>
                  {mgr && <th className="px-3 py-2 font-medium">Similarity</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-hair">
                {o.groups.map((g) => <GroupLine key={g.id} o={o} g={g} />)}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {mgr && <MakeGroup o={o} />}
    </div>
  );
}

function GroupLine({ o, g }: { o: Offering; g: GroupRow }) {
  const mgr = o.me.manager;
  const { pending, msg, run } = useRun();
  const [edit, setEdit] = useState(false);
  const small = g.size < o.settings.min_size;
  return (
    <>
      <tr className="align-top">
        <td className="px-6 py-2.5">
          <Link href={`/dashboard/projects/${o.id}/group/${g.id}`} className="font-medium text-[#2a5ee0] hover:underline">{g.name}</Link>
          {g.late ? <p className="text-[12px] text-down">{g.late} late file{g.late === 1 ? "" : "s"}</p> : null}
        </td>
        <td className="max-w-[260px] px-3 py-2.5">
          <p className="text-ink-900">{g.title ?? "No topic yet"}</p>
          <p className="text-[12px] text-ink-500">{TOPIC_STATE[g.topic_state]}{g.domain ? `, ${g.domain}` : ""}{g.industry ? `, industry: ${g.company}` : ""}</p>
          {(mgr || g.mine) && g.topic_state === "proposed" && (
            <span className="mt-1 flex gap-2">
              <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => decideTopic(g.id, true, ""))}>Approve</Button>
              <Link href={`/dashboard/projects/${o.id}/group/${g.id}`} className="text-[12.5px] text-ink-500 underline">Send back</Link>
            </span>
          )}
        </td>
        <td className="px-3 py-2.5">
          {(g.members ?? []).map((m) => <p key={m.id}>{m.name}{m.leader ? " (leader)" : ""}</p>)}
          {small && <p className="text-[12px] text-down">Below {o.settings.min_size}</p>}
        </td>
        <td className="px-3 py-2.5">
          {g.guide ? <p>{g.guide}{g.guide_state === "proposed" ? " (not confirmed)" : ""}</p> : <p className="text-ink-500">None</p>}
          {g.co_guide && <p className="text-[12px] text-ink-500">Co-guide {g.co_guide}</p>}
          {g.external_guide && <p className="text-[12px] text-ink-500">External {g.external_guide}</p>}
          {mgr && g.prefs && g.prefs.length > 0 && !g.guide && <p className="text-[12px] text-ink-500">Choices: {g.prefs.join(", ")}</p>}
          {mgr && <button type="button" className="text-[12.5px] text-ink-500 underline" onClick={() => setEdit((v) => !v)}>{edit ? "Close" : "Change"}</button>}
        </td>
        <td className="px-3 py-2.5"><StatusDot tone={tone(g.status)}>{g.status}</StatusDot><Msg msg={msg} /></td>
        {mgr && <td className="px-3 py-2.5">{g.similarity == null ? "" : <span className={g.similarity > o.settings.similarity_limit ? "text-down" : ""}>{g.similarity}%</span>}</td>}
      </tr>
      {edit && mgr && (
        <tr><td colSpan={6} className="bg-[#fafafa] px-6 py-3"><GuideForm o={o} g={g} done={() => setEdit(false)} /></td></tr>
      )}
    </>
  );
}

function GuideForm({ o, g, done }: { o: Offering; g: GroupRow; done: () => void }) {
  const { pending, msg, run } = useRun();
  const staff = o.staff ?? [];
  const guides = o.guides;
  const submit = (f: FormData) => run(() => setGuide(g.id, Number(f.get("guide")) || null, Number(f.get("co")) || null, String(f.get("ext") ?? ""), String(f.get("org") ?? "")),
    (r) => { if (r.ok) done(); });
  return (
    <form action={submit} className="grid gap-3 sm:grid-cols-4">
      <Field label="Guide" htmlFor={`gg-${g.id}`}>
        <Select id={`gg-${g.id}`} name="guide" defaultValue={g.guide_id ?? ""}>
          <option value="">None</option>
          <optgroup label="Guides of this project">{guides.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.load}/{s.capacity})</option>)}</optgroup>
          <optgroup label="Other staff">{staff.filter((s) => !guides.some((x) => x.id === s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
        </Select>
      </Field>
      <Field label="Co-guide" htmlFor={`gc-${g.id}`}>
        <Select id={`gc-${g.id}`} name="co" defaultValue={g.co_guide_id ?? ""}>
          <option value="">None</option>
          {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </Field>
      <Field label="External guide" htmlFor={`ge-${g.id}`}><Input id={`ge-${g.id}`} name="ext" maxLength={120} defaultValue={g.external_guide ?? ""} /></Field>
      <Field label="Their organisation" htmlFor={`go-${g.id}`}><Input id={`go-${g.id}`} name="org" maxLength={120} defaultValue={g.external_org ?? ""} /></Field>
      <div className="flex items-center gap-3 sm:col-span-4">
        <Button type="submit" size="sm" disabled={pending}>Save</Button>
        <span className="text-[12.5px] text-ink-500">{o.me.hod ? "Saved as confirmed." : "The HoD confirms it."}</span>
        <Msg msg={msg} />
      </div>
    </form>
  );
}

// the HoD or coordinator makes a group and puts students in it
function MakeGroup({ o }: { o: Offering }) {
  const { pending, msg, run } = useRun();
  const free = o.without_group ?? [];
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= o.settings.max_size ? p : [...p, id]));
  return (
    <Card>
      <CardHeader title="Make a group" />
      <CardBody className="space-y-3">
        {free.length === 0 ? <p className="text-[13.5px] text-ink-500">Every student taking this project is in a group. Students come from course registration and the class sections in Settings.</p> : (
          <>
            <p className="text-[13px] text-ink-500">Pick up to {o.settings.max_size} students. The first one picked leads the group. To move a student, open their group.</p>
            <div className="grid gap-1 sm:grid-cols-3">
              {free.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-[13.5px]">
                  <input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} /> {s.name} <span className="text-ink-500">{s.adm}</span>
                </label>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <Button size="sm" disabled={pending || picked.length === 0} onClick={() => run(() => createGroup(o.id, "", picked), (r) => { if (r.ok) setPicked([]); })}>
                Make group of {picked.length}
              </Button>
              <Msg msg={msg} />
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}

// ------------------------------------------------------------ guides and topics
function GuidesTopics({ o }: { o: Offering }) {
  const mgr = o.me.manager;
  const isGuide = o.guides.some((g) => g.id === o.me.staff_id);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {mgr ? <GuideList o={o} /> : (
        <Card>
          <CardHeader title="Guides" />
          <ul className="divide-y divide-hair">
            {o.guides.map((g) => <li key={g.id} className="flex justify-between px-6 py-2.5 text-[13.5px]"><span>{g.name}</span><span className="text-ink-500">{g.load} of {g.capacity} groups</span></li>)}
          </ul>
        </Card>
      )}
      <Card>
        <CardHeader title="Topics faculty offer" />
        <ul className="divide-y divide-hair">
          {o.topics.length === 0 && <li className="px-6 py-3 text-[13.5px] text-ink-500">None yet.</li>}
          {o.topics.map((t) => <TopicLine key={t.id} o={o} t={t} />)}
        </ul>
        {(mgr || isGuide) && <CardBody><TopicForm offering={o.id} /></CardBody>}
      </Card>
    </div>
  );
}

function GuideList({ o }: { o: Offering }) {
  const { pending, msg, run } = useRun();
  const [rows, setRows] = useState(o.guides.map((g) => ({ staff_id: g.id, name: g.name, capacity: g.capacity as number | null, load: g.load, first: g.first_choice })));
  const [add, setAdd] = useState("");
  const staff = (o.staff ?? []).filter((s) => !rows.some((r) => r.staff_id === s.id));
  return (
    <Card>
      <CardHeader title="Guides" />
      <CardBody className="space-y-3">
        <p className="text-[13px] text-ink-500">Each guide takes up to {o.settings.guide_capacity} groups unless you set their own number.</p>
        {rows.length > 0 && (
          <table className="w-full text-[13.5px]">
            <thead><tr className="text-left text-[12.5px] text-ink-500"><th className="py-1 font-medium">Guide</th><th className="py-1 font-medium">Groups now</th><th className="py-1 font-medium">First choice of</th><th className="py-1 font-medium">Most groups</th><th /></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.staff_id}>
                  <td className="py-1">{r.name}</td><td className="py-1">{r.load}</td><td className="py-1">{r.first}</td>
                  <td className="py-1"><Input aria-label={`Most groups for ${r.name}`} type="number" min={0} max={30} className="w-20" value={r.capacity ?? ""}
                    onChange={(e) => setRows((x) => x.map((y, k) => (k === i ? { ...y, capacity: e.target.value === "" ? null : Number(e.target.value) } : y)))} /></td>
                  <td className="py-1 text-right">{r.load === 0 && <button type="button" className="text-[12.5px] text-ink-500 underline" onClick={() => setRows((x) => x.filter((_, k) => k !== i))}>Remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Add a guide" htmlFor="gl-add">
            <Select id="gl-add" value={add} onChange={(e) => setAdd(e.target.value)} className="w-64">
              <option value="">Choose</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Button size="sm" variant="subtle" disabled={!add} onClick={() => { const s = staff.find((x) => String(x.id) === add); if (s) setRows((x) => [...x, { staff_id: s.id, name: s.name, capacity: null, load: 0, first: 0 }]); setAdd(""); }}>Add</Button>
          <Button size="sm" disabled={pending} onClick={() => run(() => setGuides(o.id, rows.map((r) => ({ staff_id: r.staff_id, capacity: r.capacity }))))}>Save guides</Button>
          <Msg msg={msg} />
        </div>
      </CardBody>
    </Card>
  );
}

function TopicLine({ o, t }: { o: Offering; t: Offering["topics"][number] }) {
  const { pending, msg, run } = useRun();
  const mine = o.me.manager || t.by_id === o.me.staff_id;
  return (
    <li className="px-6 py-2.5 text-[13.5px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-ink-900">{t.title}</p>
          <p className="text-[12px] text-ink-500">{[t.domain, t.by, t.taken ? "taken" : "free"].filter(Boolean).join(", ")}</p>
          {t.abstract && <p className="mt-0.5 text-[12.5px] text-ink-700">{t.abstract}</p>}
        </div>
        {mine && !t.taken && <button type="button" disabled={pending} className="text-[12.5px] text-ink-500 underline" onClick={() => run(() => deleteTopic(t.id))}>Remove</button>}
      </div>
      <Msg msg={msg} />
    </li>
  );
}

function TopicForm({ offering }: { offering: number }) {
  const { pending, msg, run } = useRun();
  const [k, setK] = useState(0);
  const submit = (f: FormData) => run(() => saveTopic(null, offering, String(f.get("title") ?? ""), String(f.get("abstract") ?? ""), String(f.get("domain") ?? "")),
    (r) => { if (r.ok) setK((x) => x + 1); });
  return (
    <form key={k} action={submit} className="space-y-2">
      <Field label="Offer a topic" htmlFor="tf-title"><Input id="tf-title" name="title" required minLength={3} maxLength={200} /></Field>
      <Field label="Domain" htmlFor="tf-domain"><Input id="tf-domain" name="domain" maxLength={80} placeholder="Machine learning, IoT, Web" /></Field>
      <Field label="Short abstract" htmlFor="tf-abs"><Textarea id="tf-abs" name="abstract" rows={2} maxLength={2000} /></Field>
      <div className="flex items-center gap-3"><Button type="submit" size="sm" disabled={pending}>Add topic</Button><Msg msg={msg} /></div>
    </form>
  );
}

// ------------------------------------------------------------ reviews
function Reviews({ o }: { o: Offering }) {
  const mgr = o.me.manager;
  const [editing, setEditing] = useState<number | "new" | null>(null);
  return (
    <div className="space-y-4">
      {o.reviews.length === 0 && <Card><CardBody><p className="text-[13.5px] text-ink-500">No reviews planned yet.{mgr ? " Add Review 1, 2, 3 and the final viva below." : ""}</p></CardBody></Card>}
      {o.reviews.map((r) => (
        editing === r.id ? <ReviewForm key={r.id} o={o} r={r} done={() => setEditing(null)} /> : <ReviewCard key={r.id} o={o} r={r} edit={() => setEditing(r.id)} />
      ))}
      {mgr && (editing === "new" ? <ReviewForm o={o} r={null} done={() => setEditing(null)} /> : (
        <div className="flex gap-2">
          <Button size="sm" variant="subtle" onClick={() => setEditing("new")}>Add a review</Button>
        </div>
      ))}
    </div>
  );
}

function ReviewCard({ o, r, edit }: { o: Offering; r: ReviewRow; edit: () => void }) {
  const mgr = o.me.manager;
  const { pending, msg, run } = useRun();
  const [sched, setSched] = useState(false);
  return (
    <Card>
      <CardHeader title={r.name} action={
        <span className="flex flex-wrap items-center gap-2">
          <Link href={`/dashboard/projects/${o.id}/sheet/${r.id}`} className="text-[13px] text-[#2a5ee0] hover:underline">{r.kind === "viva" ? "Joint marks sheet" : "Marks sheet"}</Link>
          {mgr && <Button size="sm" variant="ghost" onClick={() => setSched((v) => !v)}>{sched ? "Close schedule" : "Schedule"}</Button>}
          {mgr && <Button size="sm" variant="ghost" onClick={edit}>Edit</Button>}
        </span>} />
      <CardBody className="space-y-2 text-[13.5px]">
        <p className="text-ink-700">
          {r.kind === "viva" ? "Final viva" : "Review"}{r.held_on ? ` on ${day(r.held_on)}` : ""}, out of {r.max_marks}
          {r.submit_kind ? `, ${r.submit_kind} due ${r.submit_by ? day(r.submit_by) : "(no date)"}` : ""}
        </p>
        <p className="text-[12.5px] text-ink-500">{r.criteria.map((c) => `${c.label} ${c.max}`).join(", ")}</p>
        <p className="text-[12.5px] text-ink-500">
          {r.marks} mark{r.marks === 1 ? "" : "s"} entered.{" "}
          {r.assessment_type ? `Counts in ${r.assessment_type}.` : "Not linked to the course's marks."}{" "}
          {r.sent_at ? (r.unsent ? "Changes not sent yet." : "Sent to marks.") : ""}{" "}
          {r.released_at ? "Students can see their marks." : "Hidden from students."}
        </p>
        {mgr && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {r.assessment_type_id && <Button size="sm" variant="subtle" disabled={pending || r.marks === 0} onClick={() => run(() => sendMarks(r.id))}>{r.sent_at ? "Send changes to marks" : "Send to marks"}</Button>}
            <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => releaseMarks(r.id, !r.released_at))}>{r.released_at ? "Hide from students" : "Show students their marks"}</Button>
            {r.marks === 0 && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => deleteReview(r.id))}>Remove</Button>}
            <Msg msg={msg} />
          </div>
        )}
        {sched && mgr && <Schedule o={o} r={r} />}
      </CardBody>
    </Card>
  );
}

function ReviewForm({ o, r, done }: { o: Offering; r: ReviewRow | null; done: () => void }) {
  const { pending, msg, run } = useRun();
  const [kind, setKind] = useState<"review" | "viva">(r?.kind ?? "review");
  const [crit, setCrit] = useState<Criterion[]>(r?.criteria ?? [{ label: "Problem and idea", max: 10 }, { label: "Work done", max: 20 }, { label: "Presentation", max: 10 }, { label: "Answers to questions", max: 10 }]);
  const locked = !!r && r.marks > 0;
  const total = crit.reduce((a, c) => a + (Number(c.max) || 0), 0);
  const submit = (f: FormData) => run(() => saveReview(r?.id ?? null, o.id, {
    name: String(f.get("name") ?? ""), kind, held_on: String(f.get("held_on") ?? ""), submit_kind: String(f.get("submit_kind") ?? ""), submit_by: String(f.get("submit_by") ?? ""),
    criteria: crit.map((c) => ({ label: c.label, max: Number(c.max) })), assessment_type_id: Number(f.get("type")) || null,
  }), (x) => { if (x.ok) done(); });
  const setVivaDefaults = (k: "review" | "viva") => {
    setKind(k);
    if (k === "viva" && !r) setCrit([{ label: "Internal examiner", max: 50 }, { label: "External examiner", max: 50 }]);
  };
  return (
    <Card>
      <CardHeader title={r ? `Edit ${r.name}` : "New review"} />
      <CardBody>
        <form action={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Name" htmlFor="rf-name"><Input id="rf-name" name="name" required maxLength={60} defaultValue={r?.name ?? `Review ${o.reviews.length + 1}`} /></Field>
            <Field label="Kind" htmlFor="rf-kind">
              <Select id="rf-kind" value={kind} onChange={(e) => setVivaDefaults(e.target.value as "review" | "viva")} required>
                <option value="review">Review</option><option value="viva">Final viva (with external examiner)</option>
              </Select>
            </Field>
            <Field label="Date" htmlFor="rf-held"><Input id="rf-held" name="held_on" type="date" defaultValue={dateIn(r?.held_on)} /></Field>
            <Field label="File due" htmlFor="rf-sk">
              <Select id="rf-sk" name="submit_kind" defaultValue={r?.submit_kind ?? ""}>
                <option value="">None</option><option value="synopsis">Synopsis</option><option value="report">Report</option><option value="presentation">Presentation</option>
              </Select>
            </Field>
            <Field label="Due by" htmlFor="rf-sb"><Input id="rf-sb" name="submit_by" type="date" defaultValue={dateIn(r?.submit_by)} /></Field>
            <Field label="Counts in (course marks)" htmlFor="rf-type" hint="Internal assessment component of the course">
              <Select id="rf-type" name="type" defaultValue={r?.assessment_type_id ?? ""} disabled={!!r?.sent_at}>
                <option value="">Not linked</option>
                {(o.assessment_types ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}{t.part ? ` (${t.part})` : ""}</option>)}
              </Select>
            </Field>
          </div>
          <div>
            <p className="t-label mb-1">Criteria (rubric), total {total}</p>
            {locked && <p className="mb-1 text-[12.5px] text-ink-500">Marks are in, so the criteria can&apos;t change.</p>}
            <div className="space-y-1.5">
              {crit.map((c, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input aria-label={`Criterion ${i + 1}`} value={c.label} disabled={locked} maxLength={60} required
                    onChange={(e) => setCrit((x) => x.map((y, k) => (k === i ? { ...y, label: e.target.value } : y)))} />
                  <Input aria-label={`Marks for criterion ${i + 1}`} type="number" min={0.5} max={500} step={0.5} className="w-24" value={c.max} disabled={locked} required
                    onChange={(e) => setCrit((x) => x.map((y, k) => (k === i ? { ...y, max: Number(e.target.value) } : y)))} />
                  {!locked && crit.length > 1 && <button type="button" className="text-[12.5px] text-ink-500 underline" onClick={() => setCrit((x) => x.filter((_, k) => k !== i))}>Remove</button>}
                </div>
              ))}
            </div>
            {!locked && crit.length < 12 && <button type="button" className="mt-1 text-[12.5px] text-[#2a5ee0] underline" onClick={() => setCrit((x) => [...x, { label: "", max: 10 }])}>Add a criterion</button>}
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" disabled={pending}>Save</Button>
            <Button type="button" size="sm" variant="ghost" onClick={done}>Cancel</Button>
            <Msg msg={msg} />
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

// when and where each group meets its panel; the viva also names the external examiner
function Schedule({ o, r }: { o: Offering; r: ReviewRow }) {
  const { pending, msg, run } = useRun();
  const staff = o.staff ?? [];
  const [rows, setRows] = useState<SlotInput[]>(o.groups.map((g) => {
    const x = (r.slots ?? []).find((y) => y.group_id === g.id);
    return x ? { group_id: g.id, at: x.at, venue: x.venue ?? "", panel: x.panel, examiner: x.examiner ?? "", examiner_org: x.examiner_org ?? "" }
      : { group_id: g.id, at: null, venue: "", panel: g.guide_id ? [g.guide_id] : [], examiner: "", examiner_org: "" };
  }));
  const set = (i: number, p: Partial<SlotInput>) => setRows((x) => x.map((y, k) => (k === i ? { ...y, ...p } : y)));
  return (
    <div className="space-y-2 border-t border-hair pt-3">
      <p className="text-[12.5px] text-ink-500">The guide is on the panel unless you change it. Hold Ctrl to pick several panel members.</p>
      {o.groups.map((g, i) => (
        <div key={g.id} className="grid items-end gap-2 sm:grid-cols-[120px_190px_120px_1fr_1fr]">
          <p className="pb-1.5 text-[13.5px] font-medium">{g.name}</p>
          <Input aria-label={`When, ${g.name}`} type="datetime-local" value={localIn(rows[i].at)} onChange={(e) => set(i, { at: localOut(e.target.value) })} />
          <Input aria-label={`Venue, ${g.name}`} placeholder="Venue" maxLength={80} value={rows[i].venue} onChange={(e) => set(i, { venue: e.target.value })} />
          <select aria-label={`Panel, ${g.name}`} multiple size={3} className="w-full rounded-[6px] border border-[#d6d9d8] px-1 text-[13px]"
            value={rows[i].panel.map(String)} onChange={(e) => set(i, { panel: Array.from(e.target.selectedOptions).map((x) => Number(x.value)).slice(0, 8) })}>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {r.kind === "viva" ? (
            <div className="grid gap-1">
              <Input aria-label={`External examiner, ${g.name}`} placeholder="External examiner" maxLength={120} value={rows[i].examiner} onChange={(e) => set(i, { examiner: e.target.value })} />
              <Input aria-label={`Examiner's institution, ${g.name}`} placeholder="Their institution" maxLength={120} value={rows[i].examiner_org} onChange={(e) => set(i, { examiner_org: e.target.value })} />
            </div>
          ) : <span />}
        </div>
      ))}
      <div className="flex items-center gap-3">
        <Button size="sm" disabled={pending} onClick={() => run(() => saveSchedule(r.id, rows))}>Save schedule</Button>
        <Msg msg={msg} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------ settings
function SettingsForm({ o }: { o: Offering }) {
  const { pending, msg, run } = useRun();
  const s = o.settings;
  const [sections, setSections] = useState<number[]>(s.section_ids ?? []);
  const submit = (f: FormData) => run(() => saveOffering(o.id, {
    course_id: o.course.id, semester_id: o.semester.id, department_id: o.department?.id ?? null, title: String(f.get("title") ?? ""),
    coordinator_id: Number(f.get("coordinator")) || null, section_ids: sections, min_size: Number(f.get("min")), max_size: Number(f.get("max")),
    formation: String(f.get("formation")), topics: String(f.get("topics")), pref_count: Number(f.get("prefs")), guide_capacity: Number(f.get("capacity")),
    groups_by: String(f.get("groups_by") ?? ""), topics_by: String(f.get("topics_by") ?? ""), prefs_by: String(f.get("prefs_by") ?? ""),
    similarity_limit: Number(f.get("sim")), log_on: f.get("log_on") === "on", status: String(f.get("status")),
  }));
  return (
    <Card>
      <CardBody>
        <form action={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Name" htmlFor="sf-title"><Input id="sf-title" name="title" required maxLength={120} defaultValue={o.title} /></Field>
            <Field label="Coordinator" htmlFor="sf-coord">
              <Select id="sf-coord" name="coordinator" defaultValue={o.coordinator?.id ?? ""}>
                <option value="">None</option>
                {(o.staff ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </Select>
            </Field>
            <Field label="Status" htmlFor="sf-status">
              <Select id="sf-status" name="status" defaultValue={o.status} required>
                <option value="open">Open</option><option value="closed">Closed (students can&apos;t change anything)</option>
              </Select>
            </Field>
            <Field label="Smallest group" htmlFor="sf-min"><Input id="sf-min" name="min" type="number" min={1} max={10} defaultValue={s.min_size} required /></Field>
            <Field label="Largest group" htmlFor="sf-max"><Input id="sf-max" name="max" type="number" min={1} max={10} defaultValue={s.max_size} required /></Field>
            <Field label="Who forms groups" htmlFor="sf-form">
              <Select id="sf-form" name="formation" defaultValue={s.formation} required>
                <option value="students">Students form groups</option><option value="hod">HoD or coordinator assigns</option>
              </Select>
            </Field>
            <Field label="Topics" htmlFor="sf-topics">
              <Select id="sf-topics" name="topics" defaultValue={s.topics} required>
                <option value="both">Propose or pick a faculty topic</option><option value="propose">Students propose</option><option value="pick">Pick a faculty topic</option>
              </Select>
            </Field>
            <Field label="Guide choices per group" htmlFor="sf-prefs"><Input id="sf-prefs" name="prefs" type="number" min={1} max={5} defaultValue={s.pref_count} required /></Field>
            <Field label="Groups per guide" htmlFor="sf-cap"><Input id="sf-cap" name="capacity" type="number" min={1} max={30} defaultValue={s.guide_capacity} required /></Field>
            <Field label="Groups formed by" htmlFor="sf-gb"><Input id="sf-gb" name="groups_by" type="date" defaultValue={dateIn(s.groups_by)} /></Field>
            <Field label="Topics sent by" htmlFor="sf-tb"><Input id="sf-tb" name="topics_by" type="date" defaultValue={dateIn(s.topics_by)} /></Field>
            <Field label="Guide choices by" htmlFor="sf-pb"><Input id="sf-pb" name="prefs_by" type="date" defaultValue={dateIn(s.prefs_by)} /></Field>
            <Field label="Similarity limit (%)" htmlFor="sf-sim" hint="UGC 2018: up to 10% needs no change"><Input id="sf-sim" name="sim" type="number" min={0} max={100} step={0.5} defaultValue={s.similarity_limit} required /></Field>
          </div>
          <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="log_on" defaultChecked={s.log_on} /> Weekly log (students write, guides comment)</label>
          <div>
            <p className="t-label mb-1">Class sections taking it</p>
            <p className="mb-1 text-[12.5px] text-ink-500">Students registered for {o.course.code} this semester take it anyway. Add sections when the course is not registered for.</p>
            <div className="grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-4">
              {(o.sections ?? []).map((x) => (
                <label key={x.id} className="flex items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={sections.includes(x.id)} onChange={() => setSections((p) => (p.includes(x.id) ? p.filter((y) => y !== x.id) : [...p, x.id]))} /> {x.label}
                </label>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3"><Button type="submit" disabled={pending}>Save</Button><Msg msg={msg} /></div>
        </form>
      </CardBody>
    </Card>
  );
}

// ============================================================ student, not yet in a group
export function StudentOffering({ o }: { o: Offering }) {
  const { pending, msg, run } = useRun();
  const s = o.settings;
  const requested = o.me.requested ?? [];
  const deadlines: [string, string][] = [];
  if (s.groups_by) deadlines.push(["Form your group by", s.groups_by]);
  if (s.topics_by) deadlines.push(["Send your topic by", s.topics_by]);
  if (s.prefs_by) deadlines.push(["Choose guides by", s.prefs_by]);
  for (const r of o.reviews) {
    if (r.held_on) deadlines.push([r.name, r.held_on]);
    if (r.submit_kind && r.submit_by) deadlines.push([`${r.submit_kind[0].toUpperCase()}${r.submit_kind.slice(1)} due`, r.submit_by]);
  }
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Your group" />
        <CardBody className="space-y-3">
          {o.status === "closed" ? <Note>This project is closed.</Note>
            : s.formation === "hod" ? <Note>Your head of department puts students in groups. You will see your group here.</Note> : (
            <>
              <p className="text-[13.5px] text-ink-700">Groups have {s.min_size === s.max_size ? s.max_size : `${s.min_size} to ${s.max_size}`} students. Start one and others ask to join, or ask to join a group below.</p>
              <div className="flex items-center gap-3">
                <Button size="sm" disabled={pending} onClick={() => run(() => createGroup(o.id, "", null))}>Start a group</Button>
                <Msg msg={msg} />
              </div>
            </>
          )}
        </CardBody>
        {s.formation === "students" && o.status === "open" && o.groups.length > 0 && (
          <ul className="divide-y divide-hair border-t border-hair">
            {o.groups.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-2.5 text-[13.5px]">
                <div className="min-w-0">
                  <p className="text-ink-900">{g.name}{g.title ? `: ${g.title}` : ""}</p>
                  <p className="text-[12.5px] text-ink-500">{(g.members ?? []).map((m) => m.name).join(", ")}</p>
                </div>
                {requested.includes(g.id) ? (
                  <span className="flex items-center gap-2 text-[12.5px] text-ink-500">Asked
                    <button type="button" className="underline" disabled={pending} onClick={() => run(() => leaveGroup(g.id))}>Take back</button></span>
                ) : g.size >= s.max_size ? <span className="text-[12.5px] text-ink-500">Full</span>
                  : <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => joinGroup(g.id))}>Ask to join</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {deadlines.length > 0 && (
        <Card>
          <CardHeader title="Dates" />
          <ul className="divide-y divide-hair">
            {deadlines.map(([k, v], i) => <li key={i} className="flex justify-between px-6 py-2 text-[13.5px]"><span>{k}</span><span>{day(v)}</span></li>)}
          </ul>
        </Card>
      )}
      {o.topics.length > 0 && (
        <Card>
          <CardHeader title="Topics faculty offer" />
          <ul className="divide-y divide-hair">
            {o.topics.map((t) => (
              <li key={t.id} className="px-6 py-2.5 text-[13.5px]">
                <p>{t.title}{t.taken ? <span className="text-ink-500"> (taken)</span> : null}</p>
                <p className="text-[12px] text-ink-500">{[t.domain, t.by].filter(Boolean).join(", ")}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
