"use client";
// One project for the staff who run it, guide in it or review it: the groups, who guides them, the topics on offer and the reviews.
// Everything about one of them opens at the side; a group and a marks sheet have pages of their own.
import { StaffFace, StaffName, StudentFace, StudentName } from "@/ui/student-name";
import { termName } from "@/lib/terms";
import { useState } from "react";
import { day } from "@/components/graduation/bits";
import { Figures } from "@/components/lead/figures";
import { PickOne } from "@/components/lead/pick";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, useAct } from "@/components/student/records";
import { Btn, BtnRow, Fld, IconBtn, Input, Note, PageHead, Select, Tabs, Textarea } from "@/ui/parts";
import { Bar, Checkbox, Choices, ConfirmDialog, SidePanel } from "@/ui/kit";
import {
  autoAllot, confirmGuides, createGroup, decideJoin, decideTopic, deleteReview, deleteTopic, releaseMarks, saveOffering,
  saveReview, saveSchedule, saveTopic, sendMarks, setGuide, setGuides, type SlotInput,
} from "@/app/dashboard/projects/actions";
import { FORMATION, TOPICS } from "./home";
import { dateIn, localIn, localOut } from "./shared";
import { FILE_KIND, TOPIC_STATE, type Criterion, type GroupRow, type Offering, type ReviewRow } from "./types";

type Tab = "groups" | "guides" | "topics" | "reviews";
type Act = ReturnType<typeof useAct>;
type P = { o: Offering; act: Act };
const Oops = ({ act }: { act: Act }) => (act.problem ? <Note ok={false}>{act.problem}</Note> : null);
/** Where a group stands: a red mark only when somebody has to act. */
export const Stands = ({ word }: { word: string }) => word === "Topic returned" || word === "Needs guide" ? <State kind="act" word={word} /> : word === "Completed" || word === "Viva done" ? <State kind="ok" word={word} /> : <>{word}</>;

export function OfferingWorkspace({ o, tab }: { o: Offering; tab: string }) {
  const act = useAct(), mgr = o.me.manager, c = o.counts, base = `/dashboard/projects/${o.id}`;
  const now: Tab = tab === "guides" || tab === "topics" || tab === "reviews" ? tab : "groups";
  const [open, setOpen] = usePanelOpen<string>(tab === "settings" && mgr ? "settings" : null);
  const reviews = now === "reviews";
  return (
    <div>
      <PageHead title={o.title} back={{ href: "/dashboard/projects", label: "Projects" }}><Btn icon="info" onClick={() => setOpen("about")}>About</Btn>{mgr && <Btn icon="settings" onClick={() => { act.setProblem(null); setOpen("settings"); }}>Settings</Btn>}</PageHead>
      {c && <Figures items={reviews
        ? [{ title: "Reviews held, not marked", value: c.reviews_pending, bad: c.reviews_pending > 0 }, { title: "Late files", value: c.late_files, bad: c.late_files > 0 }, { title: "Files not handed in", value: c.missing_files, bad: c.missing_files > 0 }, { title: `Over ${o.settings.similarity_limit}% similarity`, value: c.over_similarity, bad: c.over_similarity > 0 }]
        : [{ title: "Not in a group", value: `${c.without_group}/${c.eligible}`, bad: c.without_group > 0 }, { title: "Groups without a guide", value: `${c.without_guide}/${c.groups}`, bad: c.without_guide > 0 }, { title: "Guides to confirm", value: c.guides_unconfirmed, bad: c.guides_unconfirmed > 0 }, { title: "Topics to approve", value: c.topics_pending, bad: c.topics_pending > 0 }]} />}
      <div className="mt-6"><Tabs label="Project" items={([["groups", "Groups"], ["guides", "Guides"], ["topics", "Topics on offer"], ["reviews", "Reviews and marks"]] as const).map(([k, label]) => ({ href: k === "groups" ? base : `${base}?tab=${k}`, label, active: now === k, needs: k === "groups" && mgr ? c?.requests : 0 }))} /></div>
      {now === "groups" ? <Groups o={o} act={act} /> : now === "guides" ? <Guides o={o} act={act} /> : now === "topics" ? <Topics o={o} act={act} /> : <Reviews o={o} act={act} />}
      <SidePanel open={open === "about"} onClose={() => setOpen(null)} title="About this project">
        <Facts facts={[["Course", `${o.course.code} ${o.course.name}`], ["Credits", o.course.credits], ["Semester", `${o.semester.year} ${o.semester.kind in { odd: 1, even: 1, summer: 1 } ? o.semester.kind : termName(o.semester.kind).toLowerCase()}`], ["Department", o.department?.name], ["Coordinator", o.coordinator ? <StaffName key="c" id={o.coordinator.id} name={o.coordinator.name} /> : "Not chosen yet"], ["Status", o.status === "open" ? "Open" : "Closed"],
          ["Group size", `${o.settings.min_size} to ${o.settings.max_size}`], ["Groups per guide", o.settings.guide_capacity], ["Similarity limit", `${o.settings.similarity_limit}%`], ["Groups formed by", day(o.settings.groups_by)], ["Topics sent by", day(o.settings.topics_by)], ["Guide choices by", day(o.settings.prefs_by)]]} />
      </SidePanel>
      <SidePanel open={open === "settings" && mgr} onClose={() => setOpen(null)} title="Project settings"><SettingsForm o={o} act={act} done={() => setOpen(null)} /></SidePanel>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// ------------------------------------------------------------ groups
function Groups({ o, act }: P) {
  const { pending, run, setProblem } = act, mgr = o.me.manager, s = o.settings;
  const [open, setOpen] = usePanelOpen<string>(null);
  const show = (k: string | null) => { setProblem(null); setOpen(k); };
  const g = o.groups.find((x) => String(x.id) === open) ?? null, proposed = o.groups.filter((x) => x.guide_state === "proposed").length;
  const tests: [string, string, (x: GroupRow) => boolean][] = [["topic", "Topic to approve", (x) => x.topic_state === "proposed"], ["none", "No topic yet", (x) => x.topic_state === "none"], ["guide", "Without a guide", (x) => !x.guide], ["confirm", "Guide to confirm", (x) => x.guide_state === "proposed"],
    ["small", "Too few members", (x) => x.size < s.min_size], ["late", "Late files", (x) => !!x.late], ["same", "Over the similarity limit", (x) => x.similarity != null && x.similarity > s.similarity_limit]];
  const used = tests.filter(([, , t]) => o.groups.some(t));
  return (
    <>
      {mgr && (o.requests ?? []).length > 0 && (
        <section aria-label="Asking to join" className="mb-8"><h2 className="ct-h2 mb-3">Asking to join a group</h2>
          <ul className="space-y-2">{(o.requests ?? []).map((r) => (
            <li key={`${r.group_id}-${r.student_id}`} className="flex flex-wrap items-center gap-3 rounded-[8px] bg-panel py-2 pl-4 pr-2"><span className="min-w-0 flex-1"><StudentName id={r.student_id} name={r.name}><b className="font-semibold">{r.name}</b> ({r.adm}) to {o.groups.find((x) => x.id === r.group_id)?.name ?? "a group"}</StudentName></span>
              <Btn disabled={pending} onClick={() => run(() => decideJoin(r.group_id, r.student_id, false))}>Decline</Btn><Btn disabled={pending} onClick={() => run(() => decideJoin(r.group_id, r.student_id, true))}>Add</Btn></li>))}</ul></section>
      )}
      {act.problem && !open && <div className="mb-4"><Note ok={false}>{act.problem}</Note></div>}
      <Records title="Groups" rows={o.groups} rowKey={(x) => String(x.id)} name={(x) => x.name} none="No groups yet" page={30} open={open} onOpen={show}
        right={mgr && <>
          <Btn disabled={pending} onClick={() => run(() => autoAllot(o.id))}>Allot guides by choice</Btn>
          {o.me.hod && proposed > 0 && <Btn disabled={pending} onClick={() => run(() => confirmGuides(o.id, null))}>Confirm {proposed} guide{proposed === 1 ? "" : "s"}</Btn>}
          <Btn kind="primary" icon="new" onClick={() => show("new")}>Make a group</Btn></>}
        filters={used.length ? [{ key: "show", label: "Show", all: "All groups", options: used.map(([value, label, t]) => ({ value, label: `${label} (${o.groups.filter(t).length})` })), test: (x, v) => tests.find(([k]) => k === v)![2](x) }] : []}
        cols={[{ head: "Group", cell: (x) => x.name, width: "13%", lead: true }, { head: "Topic", cell: (x) => x.title ?? "" }, { head: "Members", cell: (x) => (x.size < s.min_size ? `${x.size}, needs ${s.min_size}` : x.size), align: "r", width: "11%" }, { head: "Guide", cell: (x) => (x.guide ? <StaffName id={x.guide_id} name={x.guide}>{x.guide}{x.guide_state === "proposed" ? " (to confirm)" : ""}</StaffName> : ""), width: "20%" },
          { head: "Stands at", cell: (x) => <Stands word={x.status} />, width: "17%" }, ...(mgr ? [{ head: "Similarity", cell: (x: GroupRow) => (x.similarity == null ? "" : `${x.similarity}%`), align: "r" as const, width: "10%" }] : [])]} />
      <SidePanel open={!!g} onClose={() => show(null)} title={g?.name ?? ""} foot={g && <>{(mgr || g.mine) && g.topic_state === "proposed" && <Btn disabled={pending} onClick={() => run(() => decideTopic(g.id, true, ""))}>Approve the topic</Btn>}<Btn kind="primary" href={`/dashboard/projects/${o.id}/group/${g.id}`}>Open the group</Btn></>}>
        {g && <div className="space-y-6">
          <Facts facts={[["Topic", g.title ?? "No topic yet"], ["Approval", g.title && TOPIC_STATE[g.topic_state]], ["Domain", g.domain], ["Company", g.industry && g.company], ["Members", (g.members ?? []).map((m) => <span key={m.id} className="block py-0.5"><StudentName id={m.id} name={m.name}>{m.name}{m.leader ? " (leader)" : ""}</StudentName></span>)],
            ["Guide", g.guide ? <StaffName key="g" id={g.guide_id} name={g.guide}>{g.guide}{g.guide_state === "proposed" ? ", not confirmed" : ""}</StaffName> : "None"], ["Co-guide", g.co_guide && <StaffName key="c" id={g.co_guide_id} name={g.co_guide} />], ["External guide", g.external_guide], ["Their choices", !g.guide && g.prefs?.join(", ")], ["Late files", g.late || null], ["Similarity", g.similarity != null && `${g.similarity}% (limit ${s.similarity_limit}%)`]]} />
          {mgr && <GuideForm key={g.id} o={o} g={g} act={act} />}<Oops act={act} /></div>}
      </SidePanel>
      <SidePanel open={open === "new" && mgr} onClose={() => show(null)} title="Make a group"><MakeGroup o={o} act={act} done={() => show(null)} /></SidePanel>
    </>
  );
}

function GuideForm({ o, g, act }: P & { g: GroupRow }) {
  const s = (v: number | null | undefined) => (v ? String(v) : "");
  const [guide, setG] = useState(s(g.guide_id)), [co, setCo] = useState(s(g.co_guide_id)), [ext, setExt] = useState(g.external_guide ?? ""), [org, setOrg] = useState(g.external_org ?? "");
  const staff = o.staff ?? [], own = new Set(o.guides.map((x) => x.id));
  return (
    <form noValidate className="space-y-5 rounded-[8px] bg-panel p-4" onSubmit={(e) => { e.preventDefault(); act.run(() => setGuide(g.id, Number(guide) || null, Number(co) || null, ext, org)); }}>
      <h3 className="text-[16px] font-semibold">Change the guide</h3>
      <PickOne label="Guide" options={[...o.guides.map((x) => ({ value: String(x.id), label: x.name, help: `${x.load}/${x.capacity} groups` })), ...staff.filter((x) => !own.has(x.id)).map((x) => ({ value: String(x.id), label: x.name }))]} value={guide} onChange={setG} />
      <PickOne label="Co-guide" options={staff.map((x) => ({ value: String(x.id), label: x.name }))} value={co} onChange={setCo} />
      <Fld label="External guide" htmlFor="gg-e"><Input id="gg-e" maxLength={120} value={ext} onChange={(e) => setExt(e.target.value)} /></Fld>
      <Fld label="Their organisation" htmlFor="gg-o"><Input id="gg-o" maxLength={120} value={org} onChange={(e) => setOrg(e.target.value)} /></Fld>
      <Btn type="submit" disabled={act.pending}>{o.me.hod ? "Save and confirm" : "Save, for the HoD to confirm"}</Btn>
    </form>
  );
}

// the HoD or coordinator makes a group and puts students in it
function MakeGroup({ o, act, done }: P & { done: () => void }) {
  const free = o.without_group ?? [], most = o.settings.max_size;
  const [picked, setPicked] = useState<number[]>([]), [q, setQ] = useState("");
  const shown = free.filter((s) => picked.includes(s.id) || `${s.name} ${s.adm}`.toLowerCase().includes(q.trim().toLowerCase()));
  if (!free.length) return <p>Every student taking this project is in a group. Students come from course registration and the sections in Settings.</p>;
  return (
    <div className="space-y-5">
      <p>Choose up to {most} students. The first one leads the group. To move a student, open their group.</p>
      {free.length > 12 && <Input type="search" aria-label="Find a student" placeholder="Name or admission number" value={q} onChange={(e) => setQ(e.target.value)} />}
      <ul className="space-y-1">{shown.map((s) => <li key={s.id} className="flex items-center gap-3"><StudentFace id={s.id} name={s.name} /><Checkbox label={picked[0] === s.id ? `${s.name}, leader` : s.name} help={s.adm} checked={picked.includes(s.id)} disabled={!picked.includes(s.id) && picked.length >= most} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))} /></li>)}</ul>
      <Oops act={act} />
      <Btn kind="primary" disabled={act.pending || !picked.length} onClick={() => act.run(() => createGroup(o.id, "", picked), done)}>{picked.length ? `Make a group of ${picked.length}` : "Make a group"}</Btn>
    </div>
  );
}

// ------------------------------------------------------------ guides
function Guides({ o, act }: P) {
  const mgr = o.me.manager, { pending, run, setProblem } = act;
  const [open, setOpen] = usePanelOpen<string>(null);
  const [most, setMost] = useState(""), [add, setAdd] = useState("");
  const show = (k: string | null) => { setProblem(null); setAdd(""); setMost(k && k !== "new" ? String(o.guides.find((x) => String(x.id) === k)?.capacity ?? "") : ""); setOpen(k); };
  const g = o.guides.find((x) => String(x.id) === open) ?? null, shut = () => show(null);
  const rows = o.guides.map((x) => ({ staff_id: x.id, capacity: x.capacity as number | null })), num = most.trim() === "" ? null : Number(most);
  const field = <Fld label="Most groups" hint={`Empty: ${o.settings.guide_capacity}, as for everyone`} htmlFor="gl-m"><Input id="gl-m" className="max-w-[120px]" type="number" min={0} max={30} value={most} onChange={(e) => setMost(e.target.value)} /></Fld>;
  return (
    <>
      <Records title="Guides" rows={o.guides} rowKey={(x) => String(x.id)} name={(x) => x.name} none="No guides yet" page={40} open={open} onOpen={mgr ? show : undefined} right={mgr && <Btn kind="primary" icon="new" onClick={() => show("new")}>Add a guide</Btn>}
        cols={[{ head: "Guide", cell: (x) => <StaffName id={x.id} name={x.name} />, lead: true }, { head: "Groups now", cell: (x) => <><span className="tabular-nums">{x.load}/{x.capacity}</span><Bar pct={x.capacity ? Math.min(100, (100 * x.load) / x.capacity) : 0} label={`${x.load}/${x.capacity} groups`} /></>, width: "28%" }, ...(mgr ? [{ head: "First choice of", cell: (x: Offering["guides"][number]) => `${x.first_choice} group${x.first_choice === 1 ? "" : "s"}`, align: "r" as const, width: "20%" }] : [])]} />
      <SidePanel open={mgr && !!g} onClose={shut} title={g?.name ?? ""} foot={g && <>{g.load === 0 && <Btn disabled={pending} onClick={() => run(() => setGuides(o.id, rows.filter((r) => r.staff_id !== g.id)), shut)}>Remove from the guides</Btn>}<Btn kind="primary" disabled={pending} onClick={() => run(() => setGuides(o.id, rows.map((r) => (r.staff_id === g.id ? { ...r, capacity: num } : r))), shut)}>Save</Btn></>}>
        {g && <div className="space-y-6"><Facts facts={[["Groups now", g.load], ["First choice of", `${g.first_choice} group${g.first_choice === 1 ? "" : "s"}`]]} />{field}<Oops act={act} /></div>}
      </SidePanel>
      <SidePanel open={mgr && open === "new"} onClose={shut} title="Add a guide" foot={<Btn kind="primary" disabled={pending || !add} onClick={() => run(() => setGuides(o.id, [...rows, { staff_id: Number(add), capacity: num }]), shut)}>Add</Btn>}>
        <div className="space-y-5"><PickOne label="Teacher" options={(o.staff ?? []).filter((s) => !o.guides.some((x) => x.id === s.id)).map((s) => ({ value: String(s.id), label: s.name }))} value={add} onChange={setAdd} />{field}<Oops act={act} /></div>
      </SidePanel>
    </>
  );
}

// ------------------------------------------------------------ topics faculty offer
function Topics({ o, act }: P) {
  const { pending, run, setProblem } = act, canAdd = o.me.manager || o.guides.some((g) => g.id === o.me.staff_id);
  const [open, setOpen] = usePanelOpen<string>(null);
  const show = (k: string | null) => { setProblem(null); setOpen(k); };
  const t = o.topics.find((x) => String(x.id) === open) ?? null;
  return (
    <>
      <Records title="Topics on offer" rows={o.topics} rowKey={(x) => String(x.id)} name={(x) => x.title} none="No topics on offer yet" page={30} open={open} onOpen={show} right={canAdd && <Btn kind="primary" icon="new" onClick={() => show("new")}>Offer a topic</Btn>}
        filters={o.topics.some((x) => x.taken) && o.topics.some((x) => !x.taken) ? [{ key: "show", label: "Show", all: "All", options: [{ value: "free", label: "Free" }, { value: "taken", label: "Taken" }], test: (x, v) => x.taken === (v === "taken") }] : []}
        cols={[{ head: "Topic", cell: (x) => x.title, lead: true }, { head: "Domain", cell: (x) => x.domain ?? "", width: "22%" }, { head: "Offered by", cell: (x) => x.by ?? "", width: "20%" }, { head: "Status", cell: (x) => (x.taken ? "Taken" : "Free"), width: "12%" }]} />
      <SidePanel open={!!t} onClose={() => show(null)} title={t?.title ?? ""} foot={t && !t.taken && (o.me.manager || t.by_id === o.me.staff_id) && <Btn kind="danger" disabled={pending} onClick={() => run(() => deleteTopic(t.id), () => show(null))}>Remove the topic</Btn>}>
        {t && <div className="space-y-6"><Facts facts={[["Domain", t.domain], ["Offered by", t.by], ["Status", t.taken ? "Taken" : "Free"]]} />{t.abstract && <p className="whitespace-pre-line">{t.abstract}</p>}<Oops act={act} /></div>}
      </SidePanel>
      <SidePanel open={open === "new" && canAdd} onClose={() => show(null)} title="Offer a topic">
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => saveTopic(null, o.id, String(f.get("title") ?? ""), String(f.get("abstract") ?? ""), String(f.get("domain") ?? "")), () => show(null)); }}>
          <Fld label="Topic" htmlFor="tf-t"><Input id="tf-t" name="title" required minLength={3} maxLength={200} /></Fld>
          <Fld label="Domain" htmlFor="tf-d"><Input id="tf-d" name="domain" maxLength={80} placeholder="Machine learning, IoT, Web" /></Fld>
          <Fld label="Short abstract" htmlFor="tf-a"><Textarea id="tf-a" name="abstract" rows={4} maxLength={2000} /></Fld>
          <Oops act={act} /><Btn type="submit" kind="primary" disabled={pending}>Add the topic</Btn>
        </form>
      </SidePanel>
    </>
  );
}

// ------------------------------------------------------------ reviews
function Reviews({ o, act }: P) {
  const mgr = o.me.manager, { pending, run, setProblem } = act;
  const [open, setOpen] = usePanelOpen<string>(null);       // "<id>", "edit:<id>", "when:<id>" or "new"
  const [gone, setGone] = useState(false);
  const show = (k: string | null) => { setProblem(null); setOpen(k); };
  const [what, id] = open?.includes(":") ? open.split(":") : ["see", open], r = o.reviews.find((x) => String(x.id) === id) ?? null, shut = () => show(null);
  return (
    <>
      <Records title="Reviews" rows={o.reviews} rowKey={(x) => String(x.id)} name={(x) => x.name} none="No reviews planned yet" page={20} open={open} onOpen={show} right={mgr && <Btn kind="primary" icon="new" onClick={() => show("new")}>Add a review</Btn>}
        cols={[{ head: "Review", cell: (x) => x.name, lead: true }, { head: "Date", cell: (x) => (x.held_on ? day(x.held_on) : "Not set"), width: "13%" }, { head: "File due", cell: (x) => (x.submit_kind ? `${FILE_KIND[x.submit_kind] ?? x.submit_kind}${x.submit_by ? `, ${day(x.submit_by)}` : ""}` : ""), width: "21%" }, { head: "Out of", cell: (x) => x.max_marks, align: "r", width: "8%" },
          { head: "Marks entered", cell: (x) => x.marks, align: "r", width: "12%" }, { head: "Course marks", cell: (x) => (!x.assessment_type ? "Not linked" : x.sent_at ? (x.unsent ? <State kind="act" word="Changes to send" /> : "Sent") : "Not sent"), width: "15%" }, { head: "Students", cell: (x) => (x.released_at ? "See their marks" : "Cannot see"), width: "13%" }]} />
      <SidePanel open={!!r && what === "see"} onClose={shut} title={r?.name ?? ""} foot={r && <>{mgr && <><Btn icon="edit" onClick={() => show(`edit:${r.id}`)}>Edit</Btn><Btn icon="calendar" onClick={() => show(`when:${r.id}`)}>Schedule</Btn></>}<Btn kind="primary" href={`/dashboard/projects/${o.id}/sheet/${r.id}`}>{r.kind === "viva" ? "Joint marks sheet" : "Marks sheet"}</Btn></>}>
        {r && <div className="space-y-6">
          <Facts facts={[["Kind", r.kind === "viva" ? "Final viva" : "Review"], ["Date", r.held_on ? day(r.held_on) : "Not set"], ["File due", r.submit_kind && `${FILE_KIND[r.submit_kind] ?? r.submit_kind}, ${r.submit_by ? day(r.submit_by) : "no date"}`], ["Out of", r.max_marks], ["Marks entered", r.marks], ["Counts in", r.assessment_type ?? "Not linked to the course's marks"], ["Course marks", r.sent_at && (r.unsent ? "Changes not sent yet" : "Sent")], ["Students", r.released_at ? "Can see their marks" : "Cannot see their marks"]]} />
          <section className="space-y-3"><h3 className="text-[16px] font-semibold">Marked on</h3><Facts facts={r.criteria.map((c) => [c.label, c.max])} /></section>
          {mgr && <BtnRow align="start">
            {r.assessment_type_id && <Btn disabled={pending || r.marks === 0} onClick={() => run(() => sendMarks(r.id))}>{r.sent_at ? "Send changes to marks" : "Send to marks"}</Btn>}
            <Btn disabled={pending} onClick={() => run(() => releaseMarks(r.id, !r.released_at))}>{r.released_at ? "Hide from students" : "Show students their marks"}</Btn>
            {r.marks === 0 && <Btn kind="danger" disabled={pending} onClick={() => { setProblem(null); setGone(true); }}>Remove</Btn>}</BtnRow>}
          {!gone && <Oops act={act} />}</div>}
      </SidePanel>
      <SidePanel open={mgr && (open === "new" || (!!r && what === "edit"))} onClose={shut} title={r ? `Edit ${r.name}` : "Add a review"}>{(open === "new" || r) && <ReviewForm key={r?.id ?? "new"} o={o} r={r} act={act} done={shut} />}</SidePanel>
      <SidePanel open={mgr && !!r && what === "when"} onClose={shut} title={r ? `Schedule for ${r.name}` : ""}>{r && <Schedule key={r.id} o={o} r={r} act={act} />}</SidePanel>
      <ConfirmDialog open={gone && !!r} onClose={() => setGone(false)} title={`Remove ${r?.name ?? "this review"}?`} confirm="Remove" busy={pending} error={act.problem} onConfirm={() => r && run(() => deleteReview(r.id), () => { setGone(false); shut(); })} />
    </>
  );
}

function ReviewForm({ o, r, act, done }: P & { r: ReviewRow | null; done: () => void }) {
  const [kind, setKind] = useState<"review" | "viva">(r?.kind ?? "review");
  const [crit, setCrit] = useState<Criterion[]>(r?.criteria ?? [{ label: "Problem and idea", max: 10 }, { label: "Work done", max: 20 }, { label: "Presentation", max: 10 }, { label: "Answers to questions", max: 10 }]);
  const locked = !!r && r.marks > 0, total = crit.reduce((a, c) => a + (Number(c.max) || 0), 0);
  const submit = (f: FormData) => act.run(() => saveReview(r?.id ?? null, o.id, {
    name: String(f.get("name") ?? ""), kind, held_on: String(f.get("held_on") ?? ""), submit_kind: String(f.get("submit_kind") ?? ""), submit_by: String(f.get("submit_by") ?? ""),
    criteria: crit.map((c) => ({ label: c.label, max: Number(c.max) })), assessment_type_id: Number(f.get("type")) || null,
  }), done);
  const turn = (k: "review" | "viva") => { setKind(k); if (k === "viva" && !r) setCrit([{ label: "Internal examiner", max: 50 }, { label: "External examiner", max: 50 }]); };
  const part = (i: number, p: Partial<Criterion>) => setCrit((x) => x.map((y, k) => (k === i ? { ...y, ...p } : y)));
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }}>
      <Fld label="Name" htmlFor="rf-n"><Input id="rf-n" name="name" required maxLength={60} defaultValue={r?.name ?? `Review ${o.reviews.length + 1}`} /></Fld>
      <Fld label="Kind"><Choices label="Kind" value={kind} onChange={([k]) => turn(k as "review" | "viva")} options={[{ value: "review", label: "Review" }, { value: "viva", label: "Final viva, with an external examiner" }]} /></Fld>
      <Fld label="Date" htmlFor="rf-h"><Input id="rf-h" name="held_on" type="date" defaultValue={dateIn(r?.held_on)} /></Fld>
      <div className="grid grid-cols-2 gap-4">
        <Fld label="File to hand in" htmlFor="rf-k"><Select id="rf-k" name="submit_kind" defaultValue={r?.submit_kind ?? ""}><option value="">None</option><option value="synopsis">Synopsis</option><option value="report">Report</option><option value="presentation">Presentation</option></Select></Fld>
        <Fld label="Due by" htmlFor="rf-b"><Input id="rf-b" name="submit_by" type="date" defaultValue={dateIn(r?.submit_by)} /></Fld>
      </div>
      <Fld label="Counts in" hint="A part of the course's internal marks" htmlFor="rf-t"><Select id="rf-t" name="type" defaultValue={r?.assessment_type_id ?? ""} disabled={!!r?.sent_at}><option value="">Not linked</option>{(o.assessment_types ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}{t.part ? ` (${t.part})` : ""}</option>)}</Select></Fld>
      <Fld label={`Marked on, ${total} in all`} hint={locked ? "Marks are in, so you can't change these" : undefined}>
        <div className="space-y-2">{crit.map((c, i) => (
          <div key={i} className="flex items-center gap-2"><Input className="min-w-0 flex-1" aria-label={`Part ${i + 1}`} value={c.label} disabled={locked} maxLength={60} required onChange={(e) => part(i, { label: e.target.value })} />
            <Input className="w-20!" aria-label={`Marks for part ${i + 1}`} type="number" min={0.5} max={500} step={0.5} value={c.max} disabled={locked} required onChange={(e) => part(i, { max: Number(e.target.value) })} />
            {!locked && crit.length > 1 && <IconBtn icon="x" label={`Remove part ${i + 1}`} onClick={() => setCrit((x) => x.filter((_, k) => k !== i))} />}</div>))}
          {!locked && crit.length < 12 && <Btn size={28} icon="new" onClick={() => setCrit((x) => [...x, { label: "", max: 10 }])}>Add a part</Btn>}</div>
      </Fld>
      <Oops act={act} /><Btn type="submit" kind="primary" disabled={act.pending}>{act.pending ? "Saving" : "Save"}</Btn>
    </form>
  );
}

// when and where each group meets its panel; the viva also names the external examiner
function Schedule({ o, r, act }: P & { r: ReviewRow }) {
  const staff = o.staff ?? [], nameOf = (id: number) => staff.find((s) => s.id === id)?.name ?? "";
  const [rows, setRows] = useState<SlotInput[]>(o.groups.map((g) => {
    const x = (r.slots ?? []).find((y) => y.group_id === g.id);
    return x ? { group_id: g.id, at: x.at, venue: x.venue ?? "", panel: x.panel, examiner: x.examiner ?? "", examiner_org: x.examiner_org ?? "" }
      : { group_id: g.id, at: null, venue: "", panel: g.guide_id ? [g.guide_id] : [], examiner: "", examiner_org: "" };
  }));
  const set = (i: number, p: Partial<SlotInput>) => setRows((x) => x.map((y, k) => (k === i ? { ...y, ...p } : y)));
  if (!o.groups.length) return <p>No groups yet.</p>;
  return (
    <div className="space-y-4">
      {o.groups.map((g, i) => (
        <details key={g.id} open={o.groups.length < 4} className="rounded-[8px] bg-panel p-4">
          <summary className="flex cursor-pointer flex-wrap justify-between gap-3 font-semibold"><span>{g.name}</span><span className="font-normal">{rows[i].at ? new Date(rows[i].at!).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "No time yet"}</span></summary>
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Fld label="When" htmlFor={`sc-w${g.id}`}><Input id={`sc-w${g.id}`} type="datetime-local" value={localIn(rows[i].at)} onChange={(e) => set(i, { at: localOut(e.target.value) })} /></Fld>
              <Fld label="Venue" htmlFor={`sc-v${g.id}`}><Input id={`sc-v${g.id}`} maxLength={80} value={rows[i].venue} onChange={(e) => set(i, { venue: e.target.value })} /></Fld>
            </div>
            {rows[i].panel.length > 0 && <Fld label="Panel"><ul className="space-y-1">{rows[i].panel.map((id) => <li key={id} className="flex items-center justify-between gap-2 rounded-[8px] bg-white py-1 pl-4 pr-1"><span className="flex min-w-0 items-center gap-3"><StaffFace id={id} name={nameOf(id)} />{nameOf(id) || "Teacher"}</span><IconBtn icon="x" label={`Take ${nameOf(id) || "the teacher"} off the panel`} onClick={() => set(i, { panel: rows[i].panel.filter((x) => x !== id) })} /></li>)}</ul></Fld>}
            {rows[i].panel.length < 8 && <PickOne key={rows[i].panel.length} label="Add to the panel" options={staff.filter((s) => !rows[i].panel.includes(s.id)).map((s) => ({ value: String(s.id), label: s.name }))} value="" onChange={(v) => v && set(i, { panel: [...rows[i].panel, Number(v)] })} />}
            {r.kind === "viva" && <div className="grid grid-cols-2 gap-4">
              <Fld label="External examiner" htmlFor={`sc-e${g.id}`}><Input id={`sc-e${g.id}`} maxLength={120} value={rows[i].examiner} onChange={(e) => set(i, { examiner: e.target.value })} /></Fld>
              <Fld label="Their institution" htmlFor={`sc-o${g.id}`}><Input id={`sc-o${g.id}`} maxLength={120} value={rows[i].examiner_org} onChange={(e) => set(i, { examiner_org: e.target.value })} /></Fld></div>}
          </div>
        </details>
      ))}
      <Oops act={act} /><Btn kind="primary" disabled={act.pending} onClick={() => act.run(() => saveSchedule(r.id, rows))}>{act.pending ? "Saving" : "Save the schedule"}</Btn>
    </div>
  );
}

// ------------------------------------------------------------ settings
function SettingsForm({ o, act, done }: P & { done: () => void }) {
  const s = o.settings;
  const [sections, setSections] = useState<string[]>((s.section_ids ?? []).map(String)), [coord, setCoord] = useState(o.coordinator ? String(o.coordinator.id) : "");
  const [status, setStatus] = useState<string>(o.status), [formation, setFormation] = useState<string>(s.formation), [topics, setTopics] = useState<string>(s.topics), [log, setLog] = useState(s.log_on);
  const submit = (f: FormData) => act.run(() => saveOffering(o.id, {
    course_id: o.course.id, semester_id: o.semester.id, department_id: o.department?.id ?? null, title: String(f.get("title") ?? ""),
    coordinator_id: Number(coord) || null, section_ids: sections.map(Number), min_size: Number(f.get("min")), max_size: Number(f.get("max")),
    formation, topics, pref_count: Number(f.get("prefs")), guide_capacity: Number(f.get("capacity")),
    groups_by: String(f.get("groups_by") ?? ""), topics_by: String(f.get("topics_by") ?? ""), prefs_by: String(f.get("prefs_by") ?? ""),
    similarity_limit: Number(f.get("sim")), log_on: log, status,
  }), done);
  const n = (label: string, name: string, value: number, max: number, min = 1, step = 1) => <Fld label={label} htmlFor={`sf-${name}`}><Input id={`sf-${name}`} name={name} type="number" min={min} max={max} step={step} defaultValue={value} required /></Fld>;
  const d = (label: string, name: string, value: string | null) => <Fld label={label} htmlFor={`sf-${name}`}><Input id={`sf-${name}`} name={name} type="date" defaultValue={dateIn(value)} /></Fld>;
  const two = "grid grid-cols-2 gap-4", head = "text-[16px] font-semibold";
  return (
    <form className="space-y-8" onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }}>
      <section className="space-y-5">
        <Fld label="Name" htmlFor="sf-title"><Input id="sf-title" name="title" required maxLength={120} defaultValue={o.title} /></Fld>
        <PickOne label="Coordinator" options={(o.staff ?? []).map((x) => ({ value: String(x.id), label: x.name }))} value={coord} onChange={setCoord} />
        <Fld label="Status" hint={status === "closed" ? "Students cannot change anything" : undefined}><Choices label="Status" value={status} onChange={([v]) => setStatus(v)} options={[{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }]} /></Fld>
      </section>
      <section className="space-y-5"><h3 className={head}>Groups</h3>
        <Fld label="Who forms groups"><Choices label="Who forms groups" value={formation} onChange={([v]) => setFormation(v)} options={FORMATION} /></Fld>
        <div className={two}>{n("Smallest group", "min", s.min_size, 10)}{n("Largest group", "max", s.max_size, 10)}</div>{d("Formed by", "groups_by", s.groups_by)}</section>
      <section className="space-y-5"><h3 className={head}>Topics and guides</h3>
        <Fld label="Students choose a topic"><Choices label="Students choose a topic" value={topics} onChange={([v]) => setTopics(v)} options={TOPICS} /></Fld>
        <div className={two}>{n("Guide choices of a group", "prefs", s.pref_count, 5)}{n("Groups per guide", "capacity", s.guide_capacity, 30)}{d("Topics sent by", "topics_by", s.topics_by)}{d("Guide choices by", "prefs_by", s.prefs_by)}</div></section>
      <section className="space-y-5"><h3 className={head}>Work</h3>
        <Fld label="Similarity limit, %" hint="UGC 2018: up to 10% needs no change" htmlFor="sf-sim"><Input id="sf-sim" className="max-w-[120px]" name="sim" type="number" min={0} max={100} step={0.5} defaultValue={s.similarity_limit} required /></Fld>
        <Checkbox label="Weekly log" help="Students write, guides comment" checked={log} onChange={(e) => setLog(e.target.checked)} /></section>
      {(o.sections ?? []).length > 0 && <Fld label="Sections taking it" hint={`Only if they haven't registered for ${o.course.code}. Registered students take it anyway`}><div className="max-h-60 overflow-y-auto"><Choices many label="Sections taking it" value={sections} onChange={setSections} options={(o.sections ?? []).map((x) => ({ value: String(x.id), label: x.label }))} /></div></Fld>}
      <Oops act={act} /><Btn type="submit" kind="primary" disabled={act.pending}>{act.pending ? "Saving" : "Save"}</Btn>
    </form>
  );
}
