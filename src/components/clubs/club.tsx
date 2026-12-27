"use client";
// One club (1147): About, Members, Meetings, Posts. The database sends only what this person may see; a part it does not send
// has no tab.
import { useState } from "react";
import Link from "@/components/ui/hover-link";
import { addPost, askToJoin, closeClub, clubReport, leaveClub, linkEvent, removePost, reopenClub, saveClub, saveTeachers, stayInClub } from "@/app/dashboard/clubs/actions";
import { day, Line, Notice, useAct } from "@/components/student/records";
import { downloadPdf } from "@/lib/pdf";
import { Btn, Fld, IconBtn, Input, Note, PageHead, Select, Tabs, Textarea } from "@/ui/parts";
import { Checkbox, ConfirmDialog, FactsTable, SidePanel } from "@/ui/kit";
import { Members } from "./members";
import { Meetings } from "./meetings";
import { clubReportPdf } from "./report";
import { Teachers } from "./teachers";
import type { Club, Named } from "./types";
import { StaffName, StudentName } from "@/ui/student-name";

export type Act = ReturnType<typeof useAct>;

export function ClubPage({ club, tab }: { club: Club; tab: string }) {
  const act = useAct();
  const has = [["about", "About", true], ["members", "Members", !!club.members], ["meetings", "Meetings", !!club.meetings], ["posts", "Posts", !!club.posts]] as const;
  const tabs = has.filter((t) => t[2]);
  const view = tabs.some((t) => t[0] === tab) ? tab : "about";
  return (
    <div>
      <PageHead title={club.name} back={{ href: "/dashboard/clubs", label: "Clubs" }}>
        <Mine club={club} act={act} />
      </PageHead>
      {club.closed && <Line>This club is closed. Its record stays.</Line>}
      {tabs.length > 1 && <Tabs label="Club" items={tabs.map(([k, label]) => ({ href: `/dashboard/clubs?club=${club.id}${k === "about" ? "" : `&tab=${k}`}`, label, active: view === k, needs: k === "members" ? club.requests?.length || undefined : undefined }))} />}
      {view === "about" && <About club={club} act={act} />}
      {view === "members" && <Members club={club} act={act} />}
      {view === "meetings" && <Meetings club={club} act={act} />}
      {view === "posts" && <Posts club={club} act={act} />}
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

/** What the student does with this club. */
function Mine({ club, act }: { club: Club; act: Act }) {
  const [sure, setSure] = useState(false);
  const my = club.my;
  if (!my || club.closed) return null;
  const inIt = my.state === "member";
  return (
    <>
      {my.stay && <Btn kind="primary" disabled={act.pending} onClick={() => act.run(() => stayInClub(club.id))}>Stay in this club this year</Btn>}
      {my.can_ask && !my.full && <Btn kind="primary" disabled={act.pending} onClick={() => act.run(() => askToJoin(club.id))}>Ask to join</Btn>}
      {my.state === "asked" && <Btn disabled={act.pending} onClick={() => act.run(() => leaveClub(club.id))}>Take back request</Btn>}
      {inIt && <Btn disabled={act.pending} onClick={() => setSure(true)}>Leave club</Btn>}
      <ConfirmDialog open={sure && inIt} title={`Leave ${club.name}?`} confirm="Leave" keep="Stay" busy={act.pending} error={act.problem} onClose={() => setSure(false)} onConfirm={() => act.run(() => leaveClub(club.id), () => setSure(false))} />
    </>
  );
}

const mayJoin = (c: Club) => [c.who.classes.join(", "), c.who.programmes.join(", "), c.who.years.length ? `Year ${c.who.years.join(", ")}` : ""].filter(Boolean).map((t) => <span key={t} className="block">{t}</span>);

function About({ club, act }: { club: Club; act: Act }) {
  const [panel, setPanel] = useState<"edit" | "teachers" | null>(null);
  const [shut, setShut] = useState(false);
  const [year, setYear] = useState(club.years?.[0]?.id ?? 0);
  const show = (p: typeof panel) => { if (act.pending) return; act.setProblem(null); setPanel(p); };
  const staffSide = club.as === "runs" || club.as === "manager";
  const who = mayJoin(club);
  const my = club.my;
  const mineWord = !my ? null : my.state === "member" ? my.title ?? "Member" : my.state === "asked" ? "Waiting for the teacher" : my.state === "refused" ? "Not accepted" : my.state === "removed" ? "Removed" : null;
  const download = () => act.make(async () => {
    const r = await clubReport(club.id, year);
    if (!r.ok) return r.error;
    await downloadPdf(clubReportPdf(r.report, (d) => day(d)));
  });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      {club.about && <p className="whitespace-pre-line">{club.about}</p>}
      <FactsTable facts={[
        ["Teacher in charge", club.teachers.map((t) => <span key={t.id} className="block py-0.5"><StaffName id={t.id} name={t.name} /></span>)], ["Meets", club.meets], ["Members", club.members_count], ["Seats", club.seats],
        ["Who may join", who.length ? who : "Everyone"], ["Requests", club.closed ? null : club.join_open ? (my?.full ? "All seats are taken" : "Open") : "Not open now"],
        ["You", mineWord], ["Reason", my?.state === "refused" || my?.state === "removed" ? my.reason : null],
        ["Your child", club.kids?.map((k) => (k.title ? `${k.name} (${k.title})` : k.name)).join(", ")],
      ]} />
      {(club.as === "runs" || club.can_manage) && !club.closed && (
        <div className="flex flex-wrap gap-2">
          {club.as === "runs" && <Btn kind="primary" onClick={() => show("edit")}>Edit club</Btn>}
          {club.can_manage && <Btn onClick={() => show("teachers")}>Change teacher</Btn>}
          {club.can_manage && <Btn kind="danger" disabled={act.pending} onClick={() => setShut(true)}>Close club</Btn>}
        </div>
      )}
      {club.closed && club.can_manage && <div><Btn disabled={act.pending} onClick={() => act.run(() => reopenClub(club.id))}>Open club again</Btn></div>}
      {(club.events.length > 0 || (club.pick_events?.length ?? 0) > 0) && (
        <section className="flex flex-col gap-2">
          <h2 className="t-h2">Events</h2>
          {club.events.map((e) => (
            <p key={e.id} className="flex min-h-9 items-center gap-3">
              <span className="w-32 shrink-0">{day(e.date)}</span>
              <Link prefetch={false} href={`/dashboard/calendar?event=${e.id}`} className="min-w-0 flex-1 underline underline-offset-[3px]">{e.title}</Link>
              {staffSide && !club.closed && (club.as === "runs" || club.can_manage) && <IconBtn icon="trash" label={`Take off ${e.title}`} disabled={act.pending} onClick={() => act.run(() => linkEvent(club.id, e.id, false))} />}
            </p>
          ))}
          {(club.as === "runs" || club.can_manage) && (club.pick_events?.length ?? 0) > 0 && (
            <Fld label="Add an event from the calendar" htmlFor="cl-event" className="max-w-md">
              <Select id="cl-event" value="" disabled={act.pending} onChange={(e) => { const id = Number(e.target.value); if (id) act.run(() => linkEvent(club.id, id, true)); }}>
                <option value="">Choose</option>{club.pick_events!.map((e) => <option key={e.id} value={e.id}>{`${day(e.date)}, ${e.title}`}</option>)}
              </Select>
            </Fld>
          )}
        </section>
      )}
      {staffSide && club.years && club.years.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          {club.years.length > 1 && <Fld label="Year" htmlFor="cl-year" className="w-40"><Select id="cl-year" value={year} onChange={(e) => setYear(Number(e.target.value))}>{club.years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</Select></Fld>}
          <Btn icon="download" disabled={act.pending} onClick={download}>Yearly report</Btn>
        </div>
      )}
      {act.problem && !panel && !shut && <Note ok={false}>{act.problem}</Note>}
      <ConfirmDialog open={shut} title={`Close ${club.name}?`} confirm="Close club" busy={act.pending} error={act.problem} onClose={() => setShut(false)} onConfirm={() => act.run(() => closeClub(club.id), () => setShut(false))}>
        <p>Its members, meetings and posts stay on record. The office can open it again.</p>
      </ConfirmDialog>
      <SidePanel open={panel === "edit"} title="Edit club" onClose={() => show(null)}>{panel === "edit" && <Edit club={club} act={act} done={() => setPanel(null)} />}</SidePanel>
      <SidePanel open={panel === "teachers"} title="Change teacher" onClose={() => show(null)}>{panel === "teachers" && <Staff club={club} act={act} done={() => setPanel(null)} />}</SidePanel>
    </div>
  );
}

function Edit({ club, act, done }: { club: Club; act: Act; done: () => void }) {
  const [f, setF] = useState({ name: club.name, about: club.about ?? "", meets: club.meets ?? "", open: club.join_open, seats: club.seats ? String(club.seats) : "", classes: club.for_classes, programmes: club.for_programmes, years: club.for_years });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const ticks = (legend: string, all: Named[], key: "classes" | "programmes" | "years") => all.length > 0 && (
    <fieldset className="flex flex-col gap-1">
      <legend className="ct-label mb-1.5">{legend}</legend>
      <div className="grid max-h-56 gap-x-4 overflow-y-auto sm:grid-cols-2">
        {all.map((o) => <Checkbox key={o.id} label={o.name} checked={f[key].includes(o.id)} onChange={(e) => set({ [key]: e.target.checked ? [...f[key], o.id] : f[key].filter((x) => x !== o.id) })} />)}
      </div>
    </fieldset>
  );
  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); act.run(() => saveClub(club.id, f), done); }}>
      <Fld label="Name of the club" htmlFor="cl-ename"><Input id="cl-ename" required maxLength={80} value={f.name} onChange={(e) => set({ name: e.target.value })} /></Fld>
      <Fld label="What it is for" htmlFor="cl-eabout"><Textarea id="cl-eabout" rows={4} maxLength={3000} value={f.about} onChange={(e) => set({ about: e.target.value })} /></Fld>
      <Fld label="When and where it meets" htmlFor="cl-emeets"><Input id="cl-emeets" maxLength={120} placeholder="Fridays 3 pm, Lab 2" value={f.meets} onChange={(e) => set({ meets: e.target.value })} /></Fld>
      <Checkbox label="Students can ask to join" checked={f.open} onChange={(e) => set({ open: e.target.checked })} />
      <Fld label="Seats" htmlFor="cl-eseats" hint="Empty for no limit"><Input id="cl-eseats" type="number" min={1} max={5000} value={f.seats} onChange={(e) => set({ seats: e.target.value })} /></Fld>
      <p>Tick who may join. Nothing ticked means everyone.</p>
      {ticks("Classes", club.choices?.classes ?? [], "classes")}
      {ticks("Programmes", club.choices?.programmes ?? [], "programmes")}
      {ticks("Year of study", (club.choices?.years ?? []).map((y) => ({ id: y, name: `Year ${y}` })), "years")}
      {act.problem && <Note ok={false}>{act.problem}</Note>}
      <div><Btn type="submit" kind="primary" disabled={act.pending}>Save</Btn></div>
    </form>
  );
}

function Staff({ club, act, done }: { club: Club; act: Act; done: () => void }) {
  const [chosen, setChosen] = useState(club.teachers.map((t) => t.id));
  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); act.run(() => saveTeachers(club.id, chosen), done); }}>
      <Teachers all={[...(club.staff ?? []), ...club.teachers.filter((t) => !(club.staff ?? []).some((s) => s.id === t.id))]} chosen={chosen} set={setChosen} />
      {act.problem && <Note ok={false}>{act.problem}</Note>}
      <div><Btn type="submit" kind="primary" disabled={act.pending}>Save</Btn></div>
    </form>
  );
}

function Posts({ club, act }: { club: Club; act: Act }) {
  const [body, setBody] = useState("");
  const [gone, setGone] = useState<number | null>(null);
  const may = !club.closed && (club.can_write || club.can_manage);
  const posts = club.posts ?? [];
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      {may && (
        <form noValidate className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); act.run(() => addPost(club.id, body), () => setBody("")); }}>
          <Fld label="Post to members" htmlFor="cl-post"><Textarea id="cl-post" rows={3} maxLength={3000} value={body} onChange={(e) => setBody(e.target.value)} /></Fld>
          <div><Btn type="submit" kind="primary" disabled={act.pending || !body.trim()}>Post</Btn></div>
        </form>
      )}
      {act.problem && gone === null && <Note ok={false}>{act.problem}</Note>}
      {!posts.length && <p>No posts yet.</p>}
      {posts.map((p) => (
        <article key={p.id} className="flex flex-col gap-1">
          <header className="flex min-h-8 items-center gap-3"><b className="font-medium">{p.by_staff ? <StaffName id={p.by_staff} name={p.by ?? ""} size={24} /> : p.by_student ? <StudentName id={p.by_student} name={p.by ?? ""} size={24} /> : p.by ?? "Left the institution"}</b><span>{day(p.at)}</span>
            {p.can_remove && !club.closed && <span className="ml-auto"><IconBtn icon="trash" label="Remove post" disabled={act.pending} onClick={() => { act.setProblem(null); setGone(p.id); }} /></span>}
          </header>
          <p className="whitespace-pre-line break-words">{p.body}</p>
        </article>
      ))}
      <ConfirmDialog open={gone !== null} title="Remove this post?" confirm="Remove" busy={act.pending} error={act.problem} onClose={() => setGone(null)} onConfirm={() => gone !== null && act.run(() => removePost(gone), () => setGone(null))} />
    </div>
  );
}
