"use client";
// One club (1147): About, Members, Meetings, Posts. The database sends only what this person may see; a part it does not send
// has no tab.
import { useState } from "react";
import Link from "@/components/ui/hover-link";
import { askToJoin, closeClub, clubReport, leaveClub, linkEvent, reopenClub, saveClub, saveTeachers, stayInClub } from "@/app/dashboard/clubs/actions";
import { day, Line, Notice, State, useAct } from "@/components/student/records";
import { downloadPdf } from "@/lib/pdf";
import { Btn, Fld, IconBtn, Input, Note, PageHead, Select, Tabs, Textarea } from "@/ui/parts";
import { Checkbox, ConfirmDialog, SidePanel } from "@/ui/kit";
import { Members } from "./members";
import { Meetings } from "./meetings";
import { Posts } from "./posts";
import { clubReportPdf } from "./report";
import { Teachers } from "./teachers";
import type { Club, Named } from "./types";
import { StaffFace } from "@/ui/student-name";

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
  const leads = club.as === "runs" || club.can_manage;
  const facts: [string, React.ReactNode][] = [
    ["Members", club.seats ? <>{club.members_count}<small>/{club.seats}</small></> : club.members_count], ["Meets", club.meets], ["Who may join", who.length ? who : "Everyone"],
    ["Requests to join", club.closed ? null : club.join_open ? (my?.full ? <State key="r" kind="no" word="All seats are taken" full /> : <State key="r" kind="ok" word="Open" full />) : <State key="r" kind="no" word="Not open now" full />],
    ["You", my?.state === "member" ? <State key="y" kind="ok" word={mineWord!} full /> : my?.state === "refused" || my?.state === "removed" ? <State key="y" kind="no" word={mineWord!} full /> : mineWord],
    ["Reason", my?.state === "refused" || my?.state === "removed" ? my.reason : null], ["Your child", club.kids?.map((k) => (k.title ? `${k.name} (${k.title})` : k.name)).join(", ")],
  ];
  return (
    <div className="club">
      {club.about && <section className="club-block club-wide"><h2>What do you need it for?</h2><p className="whitespace-pre-line">{club.about}</p></section>}
      <dl className="club-facts">{facts.filter(([, v]) => v != null && v !== "").map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <section className="club-block club-wide">
        <header><h2>{club.teachers.length === 1 ? "Teacher in charge" : "Teachers in charge"}</h2>{club.can_manage && !club.closed && <Btn size={28} onClick={() => show("teachers")}>Change teacher</Btn>}</header>
        {club.teachers.length ? <ul className="club-people">{club.teachers.map((t) => <li key={t.id}><StaffFace id={t.id} name={t.name} size={44} /><b>{t.name}</b></li>)}</ul> : <p>No teacher yet.</p>}
      </section>
      {(club.events.length > 0 || (club.pick_events?.length ?? 0) > 0) && (
        <section className="club-block">
          <h2>Events</h2>
          {club.events.length > 0 && <ul className="club-events">{club.events.map((e) => (
            <li key={e.id}>
              <span>{day(e.date)}</span>
              <Link prefetch={false} href={`/dashboard/calendar?event=${e.id}`}>{e.title}</Link>
              {leads && !club.closed && <IconBtn icon="trash" label={`Take off ${e.title}`} disabled={act.pending} onClick={() => act.run(() => linkEvent(club.id, e.id, false))} />}
            </li>
          ))}</ul>}
          {leads && !club.closed && (club.pick_events?.length ?? 0) > 0 && (
            <Fld label="Add an event from the calendar" htmlFor="cl-event">
              <Select id="cl-event" value="" disabled={act.pending} onChange={(e) => { const id = Number(e.target.value); if (id) act.run(() => linkEvent(club.id, id, true)); }}>
                <option value="">Choose</option>{club.pick_events!.map((e) => <option key={e.id} value={e.id}>{`${day(e.date)}, ${e.title}`}</option>)}
              </Select>
            </Fld>
          )}
        </section>
      )}
      {staffSide && club.years && club.years.length > 0 && (
        <section className="club-block">
          <h2>Yearly report</h2>
          <p>Members, meetings, attendance and events of one year, as a PDF.</p>
          <div className="mt-auto flex flex-wrap items-end gap-3">
            {club.years.length > 1 && <Fld label="Year" htmlFor="cl-year" className="w-40"><Select id="cl-year" value={year} onChange={(e) => setYear(Number(e.target.value))}>{club.years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</Select></Fld>}
            <Btn icon="download" disabled={act.pending} onClick={download}>Download</Btn>
          </div>
        </section>
      )}
      {leads && (club.can_manage || !club.closed) && (
        <div className="club-wide flex flex-wrap justify-end gap-3">
          {club.closed ? club.can_manage && <Btn disabled={act.pending} onClick={() => act.run(() => reopenClub(club.id))}>Open club again</Btn> : <>
            {club.can_manage && <Btn kind="danger" disabled={act.pending} onClick={() => setShut(true)}>Close club</Btn>}
            {club.as === "runs" && <Btn kind="primary" onClick={() => show("edit")}>Edit club</Btn>}
          </>}
        </div>
      )}
      {act.problem && !panel && !shut && <div className="club-wide"><Note ok={false}>{act.problem}</Note></div>}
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
      <Fld label="What do you need it for?" htmlFor="cl-eabout"><Textarea id="cl-eabout" rows={4} maxLength={3000} value={f.about} onChange={(e) => set({ about: e.target.value })} /></Fld>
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
