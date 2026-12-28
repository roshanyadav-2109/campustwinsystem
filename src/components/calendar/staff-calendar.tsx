"use client";
// The calendar as staff use it: the month with what is on each day, or the same as a list. A day opens at the side. The principal and
// the office also add, change and remove events there; "Applies to" lets a day off or an exam cover everyone, one class or one section.
import { useMemo, useState } from "react";
import { useI18n, useInst } from "@/i18n/provider";
import { intlTag } from "@/i18n/index";
import { higherWords } from "@/i18n/translate";
import { addNationalHolidays, deleteEvent, saveEvent, type EventKind } from "@/app/dashboard/calendar/actions";
import type { SignUps } from "@/app/dashboard/calendar/sign-up-actions";
import { EventSignUp, SignUpSetup } from "./event-sign-up";
import { PickOne } from "@/components/lead/pick";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, useAct } from "@/components/student/records";
import { Btn, BtnRow, Filter, FilterBar, Fld, IconBtn, Input, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { ConfirmDialog, SidePanel } from "@/ui/kit";
import { AddToCalendar } from "./add-to-calendar";

export type StaffEvent = {
  key: string; id: number | null; title: string; kind: string; from: string; to: string; classId: number | null; sectionId: number | null; about: string | null;
  /** a holiday copied from Eternity HR (0575): read-only here */ fromHr?: boolean;
};
export type ClassOpt = { id: number; name: string; sections: { id: number; name: string }[] };
const KIND: Record<EventKind, string> = { holiday: "Holiday", exam: "Exam", ptm: "Parent-teacher meeting", activity: "Activity or event", other: "Other" };
const word = (k: string) => KIND[k as EventKind] ?? "Other";
const pad = (n: number) => String(n).padStart(2, "0");
const blank = { id: null as number | null, title: "", kind: "holiday" as EventKind, from: "", to: "", target: "school", description: "" };

export function StaffCalendar({ title, events, today, classes, signUps = {}, openId, staff = [], college = false }: { signUps?: SignUps; /** open this event straight away */ openId?: number | null; /** who can run an event */ staff?: { id: number; name: string }[]; college?: boolean; title: string; events: StaffEvent[]; /** yyyy-mm-dd */ today: string; /** given: this person keeps the calendar */ classes: ClassOpt[] | null }) {
  const { t, locale } = useI18n();
  const inst = useInst(), everyone = higherWords("Whole school", inst), edit = !!classes;
  const [ty, tm] = today.split("-").map(Number);
  const [cur, setCur] = useState({ y: ty, m: tm - 1 });
  const [view, setView] = useState("month");
  const [open, setOpen] = usePanelOpen<string>(openId && events.some((e) => e.id === openId) ? `e:${openId}` : null);           // "d:<day>", "e:<event>" or "form"
  const [f, setF] = useState(blank);
  const [gone, setGone] = useState<StaffEvent | null>(null);
  const { pending, run, problem, setProblem, said, hush } = useAct();
  const tag = intlTag[locale];
  const long = (d: string) => new Intl.DateTimeFormat(tag, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(tag, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + i)))), [tag]); // 1 Jan 2024 is a Monday
  const on = (d: string) => events.filter((e) => e.from <= d && e.to >= d);
  const first = (new Date(Date.UTC(cur.y, cur.m, 1)).getUTCDay() + 6) % 7, count = new Date(Date.UTC(cur.y, cur.m + 1, 0)).getUTCDate();
  const move = (n: number) => setCur((c) => { const d = new Date(Date.UTC(c.y, c.m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const about = (e: StaffEvent) => {
    if (e.id == null) return "";
    if (e.sectionId) { for (const c of classes ?? []) { const s = c.sections.find((x) => x.id === e.sectionId); if (s) return `${c.name} ${s.name}`; } return "One section"; }
    if (e.classId) return `Class ${classes?.find((c) => c.id === e.classId)?.name ?? ""}`.trim();
    return everyone;
  };
  const show = (k: string | null) => { setProblem(null); setOpen(k); };
  const start = (day = "") => { setF({ ...blank, from: day }); show("form"); };
  const change = (e: StaffEvent) => { setF({ id: e.id, title: e.title, kind: e.kind as EventKind, from: e.from, to: e.to, description: e.about ?? "", target: e.sectionId ? `s:${e.sectionId}` : e.classId ? `c:${e.classId}` : "school" }); show("form"); };
  const save = () => {
    const [k, v] = f.target.split(":");
    run(() => saveEvent({ id: f.id, title: f.title, kind: f.kind, from: f.from, to: f.to || f.from, classId: k === "c" ? Number(v) : null, sectionId: k === "s" ? Number(v) : null, description: f.description }), () => setOpen(null), f.id ? "Saved." : "Added to the calendar.");
  };
  const national = () => run(async () => { const r = await addNationalHolidays(); return r.ok ? { ok: true, message: r.added ? `Added ${r.added} national holiday${r.added === 1 ? "" : "s"}.` : "The national holidays are already on the calendar." } : r; });

  const day = open?.startsWith("d:") ? open.slice(2) : null, one = open?.startsWith("e:") ? events.find((e) => `e:${e.key}` === open) : null;
  const shown = day ? on(day) : one ? [one] : [];
  const list = [...events.filter((e) => e.to >= today), ...events.filter((e) => e.to < today).reverse()];
  const kinds = [...new Set(events.map((e) => word(e.kind)))];
  const views = <Filter label="Show" value={view} onChange={(v) => { show(null); setView(v); }} options={[{ value: "month", label: "Month" }, { value: "list", label: "List" }]} />;
  return (
    <div>
      <PageHead title={title}>{edit && <><Btn disabled={pending} onClick={national}>Add national holidays</Btn><Btn kind="primary" icon="new" onClick={() => start()}>Add an event</Btn></>}</PageHead>
      {problem && !open && !gone && <div className="mb-4"><Note ok={false}>{problem}</Note></div>}
      {view === "month" ? (
        <>
          <FilterBar label="Calendar" right={<BtnRow><IconBtn icon="caret-left" label={t("x.prevMonth")} onClick={() => move(-1)} /><Btn onClick={() => setCur({ y: ty, m: tm - 1 })}>Today</Btn><IconBtn icon="caret-right" label={t("x.nextMonth")} onClick={() => move(1)} /></BtnRow>}>
            <h2 className="ct-h2 mr-3" aria-live="polite">{new Intl.DateTimeFormat(tag, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(cur.y, cur.m, 1)))}</h2>{views}
          </FilterBar>
          <div className="mb-1 grid grid-cols-7 gap-1 px-2 font-semibold" aria-hidden>{weekdays.map((w) => <span key={w}>{w}</span>)}</div>
          <div className="grid grid-cols-7 gap-1">{Array.from({ length: count }, (_, i) => {
            const d = `${cur.y}-${pad(cur.m + 1)}-${pad(i + 1)}`, l = on(d), now = d === today, place = i === 0 ? { gridColumnStart: first + 1 } : undefined;
            const inside = <><span className={`grid h-7 w-7 place-items-center rounded-full font-medium tabular-nums ${now ? "bg-[#0f62fe] text-white" : ""}`}>{i + 1}</span>
              <span className="mt-1 hidden w-full space-y-0.5 text-[13px] leading-[18px] sm:block">{l.slice(0, 2).map((e) => <span key={e.key} className={`block truncate ${e.kind === "holiday" ? "font-semibold" : ""}`}>{e.title}</span>)}{l.length > 2 && <span className="block">{l.length - 2} more</span>}</span>
              {l.length > 0 && <span className="mt-1 text-[13px] sm:hidden" aria-hidden>{l.length}</span>}</>;
            const cls = "flex min-h-[56px] min-w-0 flex-col items-start rounded-[8px] bg-panel p-1.5 text-left sm:min-h-[92px]";
            return l.length || edit
              ? <button key={d} type="button" style={place} aria-current={now ? "date" : undefined} aria-expanded={open === `d:${d}`} aria-label={`${long(d)}${l.length ? `: ${l.map((e) => e.title).join(", ")}` : ", add an event"}`} className={`${cls} hover:bg-[#e2e2e2]`} onClick={() => (l.length ? show(`d:${d}`) : start(d))}>{inside}</button>
              : <div key={d} style={place} className={cls} aria-current={now ? "date" : undefined}>{inside}</div>;
          })}</div>
        </>
      ) : <>
        <FilterBar label="Calendar">{views}</FilterBar>
        <Records title={title} rows={list} rowKey={(e) => `e:${e.key}`} name={(e) => e.title} none="Nothing in the calendar yet" page={20} open={open} onOpen={show}
          filters={[{ key: "when", label: "When", all: "All", start: events.some((e) => e.to >= today) ? "coming" : "", options: [{ value: "coming", label: "Coming up" }, { value: "past", label: "Over" }], test: (e, v) => (e.to >= today) === (v === "coming") },
            ...(kinds.length > 1 ? [{ key: "kind", label: "Kind", all: "All", options: kinds.map((k) => ({ value: k, label: k })), test: (e: StaffEvent, v: string) => word(e.kind) === v }] : [])]}
          cols={[{ head: "Date", cell: (e) => long(e.from), width: "19%" }, { head: "To", cell: (e) => (e.to > e.from ? long(e.to) : ""), width: "19%" }, { head: "Event", cell: (e) => e.title, lead: true }, { head: "Kind", cell: (e) => word(e.kind), width: "17%" }, { head: "For", cell: about, width: "14%" }]} />
      </>}

      <SidePanel open={open === "form" || shown.length > 0} onClose={() => show(null)} title={open === "form" ? (f.id ? "Change the event" : "Add an event") : day ? long(day) : one?.title ?? ""}
        foot={open === "form" ? <Btn kind="primary" disabled={pending || !f.title.trim() || !f.from} onClick={save}>{pending ? "Saving" : f.id ? "Save changes" : "Add"}</Btn> : day && edit && <Btn icon="new" onClick={() => start(day)}>Add an event</Btn>}>
        {open === "form" ? (
          <div className="space-y-5">
            <Fld label="Title" htmlFor="ev-t"><Input required id="ev-t" maxLength={160} placeholder="Diwali holidays" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Fld>
            <Fld label="Kind" htmlFor="ev-k" hint={f.kind === "holiday" ? "The attendance register opens as a holiday, and staff leave does not count the day" : undefined}><Select id="ev-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as EventKind })}>{(Object.keys(KIND) as EventKind[]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select></Fld>
            <div className="grid grid-cols-2 gap-4"><Fld label="From" htmlFor="ev-f"><Input required id="ev-f" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to && f.to < e.target.value ? e.target.value : f.to })} /></Fld><Fld label="To" hint="Empty: one day" htmlFor="ev-e"><Input id="ev-e" type="date" min={f.from || undefined} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Fld></div>
            <PickOne label="Applies to" placeholder="Class or section" options={[{ value: "school", label: everyone }, ...(classes ?? []).flatMap((c) => [{ value: `c:${c.id}`, label: `Class ${c.name}` }, ...(c.sections.length > 1 ? c.sections.map((s) => ({ value: `s:${s.id}`, label: `${c.name} ${s.name}` })) : [])])]} value={f.target} onChange={(target) => setF({ ...f, target })} />
            <Fld label="Details" htmlFor="ev-d"><Textarea id="ev-d" rows={3} maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Fld>
            {problem && <Note ok={false}>{problem}</Note>}
          </div>
        ) : <div className="space-y-6">{shown.map((e) => (
          <section key={e.key} className="space-y-3">{day && <h3 className="text-[16px] font-semibold">{e.title}</h3>}
            <Facts facts={[[e.to > e.from ? "From" : "Date", long(e.from)], ["To", e.to > e.from && long(e.to)], ["Kind", word(e.kind)], ["For", about(e)], ["About", e.about && <span key="a" className="whitespace-pre-wrap">{e.about}</span>], ["Kept in", e.fromHr && "Eternity HR, change it there"]]} />
            {e.to >= today && <AddToCalendar title={e.title} from={e.from} to={e.to} starts={e.id != null ? signUps[e.id]?.starts : null} ends={e.id != null ? signUps[e.id]?.ends : null} place={e.id != null ? signUps[e.id]?.place : null} />}
            {e.id != null && signUps[e.id] && <EventSignUp id={e.id} s={signUps[e.id]} />}
            {edit && e.id != null && !e.fromHr && e.kind !== "holiday" && <SignUpSetup key={`${e.id}${signUps[e.id] ? "s" : ""}`} id={e.id} s={signUps[e.id]} last={e.to} staff={staff} college={college} />}
            {edit && e.id != null && !e.fromHr && <BtnRow align="start"><Btn icon="edit" disabled={pending} onClick={() => change(e)}>Edit</Btn><Btn kind="danger" disabled={pending} onClick={() => { setProblem(null); setGone(e); }}>Remove</Btn></BtnRow>}</section>
        ))}</div>}
      </SidePanel>
      <ConfirmDialog open={!!gone} onClose={() => setGone(null)} title={`Remove ${gone?.title ?? ""} from the calendar?`} confirm="Remove" busy={pending} error={problem} onConfirm={() => gone?.id != null && run(() => deleteEvent(gone.id!), () => { setGone(null); setOpen(null); }, "Removed.")}>{gone?.id != null && signUps[gone.id]?.taken ? `${signUps[gone.id].taken} signed up. Their names and the report of the event go too.` : null}</ConfirmDialog>
      <Notice said={said} onClose={hush} />
    </div>
  );
}
