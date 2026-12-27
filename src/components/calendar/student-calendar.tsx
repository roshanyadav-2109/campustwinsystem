"use client";
// The calendar as a student or parent uses it: the month beside what is coming up. A day or a row opens in the side panel.
// The office's calendar, with adding and changing events, is staff-calendar.tsx.
import { useMemo, useState } from "react";
import { useI18n } from "@/i18n/provider";
import { intlTag } from "@/i18n/index";
import { IconBtn } from "@/ui/parts";
import { SidePanel } from "@/ui/kit";
import type { SignUps } from "@/app/dashboard/calendar/sign-up-actions";
import { EventSignUp, signUpWord } from "./event-sign-up";
import { AddToCalendar } from "./add-to-calendar";
import { Facts, Records, usePanelOpen } from "@/components/student/record-list";

export type CalendarEvent = { id: number; title: string; kind: string; from: string; to: string; about: string | null };
const KIND: Record<string, string> = { holiday: "Holiday", exam: "Exam", ptm: "Parent-teacher meeting", activity: "Activity", other: "Other" };
const word = (k: string) => KIND[k] ?? "Other";
const pad = (n: number) => String(n).padStart(2, "0");

export function StudentCalendar({ events, today, signUps = {}, openId }: { events: CalendarEvent[]; /** yyyy-mm-dd */ today: string; /** by event, for those with a sign-up */ signUps?: SignUps; /** open this event straight away */ openId?: number | null }) {
  const { t, locale } = useI18n();
  const [ty, tm] = today.split("-").map(Number);
  const [cur, setCur] = useState({ y: ty, m: tm - 1 });
  const [day, setDay] = usePanelOpen<string>(null);
  const tag = intlTag[locale];
  const long = (d: string) => new Intl.DateTimeFormat(tag, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(tag, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + i)))), [tag]); // 1 Jan 2024 is a Monday
  const on = (d: string) => events.filter((e) => e.from <= d && e.to >= d);
  const first = (new Date(Date.UTC(cur.y, cur.m, 1)).getUTCDay() + 6) % 7, count = new Date(Date.UTC(cur.y, cur.m + 1, 0)).getUTCDate();
  const move = (n: number) => setCur((c) => { const d = new Date(Date.UTC(c.y, c.m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const opened = day ? on(day) : [];

  const coming = events.filter((e) => e.to >= today), past = events.filter((e) => e.to < today).reverse();
  const list = [...coming, ...past];
  const joins = events.some((e) => signUps[e.id]);
  const kinds = [...new Set(events.map((e) => word(e.kind)))];
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[332px_minmax(0,1fr)]">
      <section className="rounded-[8px] bg-panel p-4" aria-label={t("nav.calendar")}>
        <div className="mb-2 flex items-center gap-1">
          <h2 className="t-h2 mr-auto text-ink-900" aria-live="polite">{new Intl.DateTimeFormat(tag, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(cur.y, cur.m, 1)))}</h2>
          <IconBtn icon="caret-left" label={t("x.prevMonth")} onClick={() => move(-1)} />
          <IconBtn icon="caret-right" label={t("x.nextMonth")} onClick={() => move(1)} />
        </div>
        <div className="grid grid-cols-7 text-center text-[12px] leading-6 text-ink-900" aria-hidden>{weekdays.map((w) => <span key={w}>{w}</span>)}</div>
        <div className="grid grid-cols-7 justify-items-center">
          {Array.from({ length: count }, (_, i) => {
            const d = `${cur.y}-${pad(cur.m + 1)}-${pad(i + 1)}`, l = on(d), now = d === today;
            const cls = `relative grid h-10 w-10 place-items-center rounded-full text-[16px] font-medium tabular-nums ${now ? "bg-[#0f62fe] text-white" : "text-ink-900"}`;
            const place = i === 0 ? { gridColumnStart: first + 1 } : undefined;
            return l.length ? (
              <button key={d} type="button" style={place} className={`${cls} ${now ? "" : "hover:bg-[#e2e2e2]"}`} aria-current={now ? "date" : undefined} aria-expanded={day === d}
                aria-label={`${long(d)}: ${l.map((e) => e.title).join(", ")}`} title={l.map((e) => e.title).join(", ")} onClick={() => setDay(d)}>
                {i + 1}<i aria-hidden className={`absolute bottom-1 h-[5px] w-[5px] rounded-full ${now ? "bg-white" : "bg-[#0f62fe]"}`} />
              </button>
            ) : <span key={d} style={place} className={cls} aria-current={now ? "date" : undefined}>{i + 1}</span>;
          })}
        </div>
      </section>

      <Records art="no-events" label={t("nav.calendar")} none="No events in the calendar yet." size={12} startOpen={openId && events.some((e) => e.id === openId) ? openId : null}
        columns={[{ label: "Date", width: "24%" }, { label: "Event" }, { label: "Kind", width: "24%" }, ...(joins ? [{ label: "Sign-up", width: "16%" }] : [])]}
        filters={[
          { key: "when", label: "Show", start: coming.length ? "coming" : "", options: [{ value: "coming", label: "Coming up" }, { value: "past", label: "Over" }, { value: "", label: "All" }] },
          ...(kinds.length > 1 ? [{ key: "kind", label: "Kind", options: [{ value: "", label: "All" }, ...kinds.map((k) => ({ value: k, label: k }))] }] : []),
        ]}
        rows={list.map((e) => ({
          id: e.id, name: e.title, cells: [long(e.from), e.title, word(e.kind), ...(joins ? [signUpWord(signUps[e.id])] : [])], tags: { when: e.to >= today ? "coming" : "past", kind: word(e.kind) },
          body: <><EventFacts e={e} long={long} />{e.to >= today && <AddToCalendar title={e.title} from={e.from} to={e.to} starts={signUps[e.id]?.starts} ends={signUps[e.id]?.ends} place={signUps[e.id]?.place} />}{signUps[e.id] && <EventSignUp id={e.id} s={signUps[e.id]} />}</>,
        }))} />

      <SidePanel open={opened.length > 0} onClose={() => setDay(null)} title={day ? long(day) : ""}>
        <div className="space-y-6">{opened.map((e) => <section key={e.id} className="space-y-2"><h3 className="t-h3 text-ink-900">{e.title}</h3><EventFacts e={e} long={long} />{e.to >= today && <AddToCalendar title={e.title} from={e.from} to={e.to} starts={signUps[e.id]?.starts} ends={signUps[e.id]?.ends} place={signUps[e.id]?.place} />}{signUps[e.id] && <EventSignUp id={e.id} s={signUps[e.id]} />}</section>)}</div>
      </SidePanel>
    </div>
  );
}

function EventFacts({ e, long }: { e: CalendarEvent; long: (d: string) => string }) {
  return <Facts facts={[[e.to > e.from ? "From" : "Date", long(e.from)], ["To", e.to > e.from && long(e.to)], ["Kind", word(e.kind)], ["About", e.about && <span key="a" className="whitespace-pre-wrap">{e.about}</span>]]} />;
}
