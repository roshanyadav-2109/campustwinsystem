import { getSession } from "@/lib/session";
import { exam } from "@/lib/exam-db";
import { createClient } from "@/lib/supabase/server";
import { getDashT } from "@/i18n/server";
import { PageHead } from "@/ui/parts";
import { StudentCalendar, type CalendarEvent } from "@/components/calendar/student-calendar";
import { StaffCalendar, type ClassOpt, type StaffEvent } from "@/components/calendar/staff-calendar";
import type { SignUps } from "./sign-up-actions";
import { guardTab } from "@/lib/access";
import { calendarApp } from "@/lib/calendar-app";
import { CalendarAppProvider } from "@/components/calendar/add-to-calendar";

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ event?: string }> }) {
  const denied = await guardTab("/dashboard/calendar");
  if (denied) return denied;
  const session = (await getSession())!;
  const supabase = await createClient();
  const { t } = await getDashT();
  const isLeader = session.staffRole === "principal" || session.staffRole === "office" || session.erpCoordinator;

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  // Events, visible to everyone in scope (RLS)
  const [{ data: events }, { data: ups }, app] = await Promise.all([
    supabase.from("event").select("id, title, event_type, start_date, end_date, class_id, section_id, description").order("start_date"),
    supabase.rpc("event_sign_ups" as never), // place, seats and who may join, for the events that have a sign-up (1112)
    calendarApp(session.schoolId).catch(() => null),
  ]);
  const signUps = (ups ?? {}) as unknown as SignUps;
  const asked = Number((await searchParams).event) || null; // a message about an event leads straight to it
  if (session.role === "student" || session.role === "guardian") {
    return (
      <CalendarAppProvider app={app}>
        <PageHead title={t("nav.calendar")} />
        <StudentCalendar today={today} signUps={signUps} openId={asked}
          events={(events ?? []).map((e) => ({ id: e.id, title: e.title, kind: e.event_type, from: e.start_date, to: e.end_date && e.end_date > e.start_date ? e.end_date : e.start_date, about: e.description }))} />
      </CalendarAppProvider>
    );
  }
  if (!isLeader) {
    // teachers: the month beside what is coming up, with the exams of their classes
    const { data: tests } = await exam(supabase).from("assessment").select("assessed_on, name");
    const seen = [...new Map((tests ?? []).filter((a) => a.assessed_on).map((a) => [`${a.assessed_on}|${a.name}`, a])).values()];
    const all: CalendarEvent[] = [
      ...(events ?? []).map((e) => ({ id: e.id, title: e.title, kind: e.event_type, from: e.start_date, to: e.end_date && e.end_date > e.start_date ? e.end_date : e.start_date, about: e.description })),
      ...seen.map((a, i) => ({ id: -1 - i, title: a.name, kind: "exam", from: a.assessed_on, to: a.assessed_on, about: null })),
    ].sort((a, b) => a.from.localeCompare(b.from));
    return <CalendarAppProvider app={app}><PageHead title={t("nav.calendar")} /><StudentCalendar today={new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date())} events={all} signUps={signUps} openId={asked} /></CalendarAppProvider>;
  }

  // Staff also see assessment/exam windows for their sections (deduped).
  const { data: assess } = await exam(supabase).from("assessment").select("assessed_on, name");
  const tests = [...new Map((assess ?? []).filter((a) => a.assessed_on).map((a) => [`${a.assessed_on}|${a.name}`, a])).entries()]
    .map(([key, a]): StaffEvent => ({ key, id: null, title: a.name, kind: "exam", from: a.assessed_on, to: a.assessed_on, classId: null, sectionId: null, about: null }));

  // the principal and the office keep the calendar
  let staff: { id: number; name: string }[] = [];
  let classes: ClassOpt[] | null = null, fromHr = new Set<number>();
  if (isLeader) {
    const [{ data: cls }, { data: sections }, { data: hr }, { data: people }] = await Promise.all([
      supabase.from("class").select("id, name, level").order("level").order("name"),
      supabase.from("section").select("id, class_id, name").order("name"),
      supabase.rpc("link_holiday_badges" as never, { p_product: "campustwin", p_org: null } as never),
      supabase.from("staff").select("id, full_name").is("left_on", null).order("full_name"),
    ]);
    classes = (cls ?? []).map((c) => ({ id: c.id, name: c.name, sections: (sections ?? []).filter((s) => s.class_id === c.id).map((s) => ({ id: s.id, name: s.name })) }));
    staff = ((people ?? []) as unknown as { id: number; full_name: string }[]).map((p) => ({ id: p.id, name: p.full_name }));
    fromHr = new Set((hr as unknown as number[] | null) ?? []);
  }
  const kept = (events ?? []).map((e): StaffEvent => ({ key: String(e.id), id: e.id, title: e.title, kind: e.event_type, from: e.start_date, to: e.end_date && e.end_date > e.start_date ? e.end_date : e.start_date,
    classId: e.class_id, sectionId: e.section_id, about: e.description, fromHr: fromHr.has(e.id) }));
  return <CalendarAppProvider app={app}><StaffCalendar title={t("announce.events")} today={today} classes={classes} signUps={signUps} openId={asked} staff={staff} college={session.school.higherEd} events={[...kept, ...tests].sort((a, b) => a.from.localeCompare(b.from))} /></CalendarAppProvider>;
}
