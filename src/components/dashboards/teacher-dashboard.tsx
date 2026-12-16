// Teacher Home (class and subject teachers). Office-home skeleton (components/dashboards/office-home.tsx):
// title row with the two everyday jobs on the right, one Summary card, then cards side by side, each as wide as
// its content. Every card streams in on its own; the reads are the same as before (teacher_my_day, class_summary,
// care plans) plus the class's attendance by day, its year so far and its marks by band.
import { Suspense, cache } from "react";
import Link from "@/components/ui/hover-link";
import { type Session } from "@/lib/session";
import { getT } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";
import { getStaffScope, type SectionMeta } from "@/lib/data/scope";
import { getSectionAttendanceRange } from "@/lib/data/attendance";
import { getClassCarePlans } from "@/lib/data/medical";
import { exam } from "@/lib/exam-db";
import { dayLabel } from "@/lib/data/charts";
import { todayIST } from "@/components/fees/shared";
import { AnnouncementsPanel, EventsPanel } from "@/components/dashboards/parts";
import { isScopedLead } from "@/lib/roles";
import { DepartmentPanel } from "@/components/dashboards/department-panel";
import { DutiesPanel } from "@/components/dashboards/duties-panel";
import { EmergencyCardButton } from "@/components/medical/emergency-card";
import { currentOrNext, type MyDay, type Period } from "@/components/dashboards/home-panels";
import { Card, PageHead, Btn, Metric, Chip, Clear, RowBlock, RowGrid, PixelGrid, AreaTrend, Columns, BarList, CAT, shade, fmtPct } from "@/ui/parts";

// One hue per card: timetable blue, class attendance mint, marks indigo, leave teal; work waiting burnt orange.
const DAY_C = "var(--ct-crimson)", ATT_C = CAT[2], MARK_C = CAT[1], LEAVE_C = CAT[7];
const num = (n: number) => Number(n).toLocaleString("en-IN");
// "2026-12-05" -> "5 Dec"
const short = (iso: string) => dayLabel(iso);

type ClassSummary = { label: string; size: number; marked: boolean; absent: string[]; leave_pending: number; at_risk: number; fee_defaulters: number; birthdays: { name: string; on: string }[] };

// ---------------------------------------------------------------- reads (one each per request)
const myDay = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("teacher_my_day" as never);
  return (data as MyDay | null) ?? null;
});
const classSummary = cache(async (sectionId: number) => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("class_summary" as never, { p_section: sectionId } as never);
  return (data as ClassSummary | null) ?? null;
});
// Students of the class below 75% this year (whole-day attendance, holidays not counted).
const below75 = cache(async (sectionId: number, yearId: number) => {
  const supabase = await createClient();
  const { data: y } = await supabase.from("academic_year").select("start_date").eq("id", yearId).maybeSingle();
  const start = (y as { start_date: string | null } | null)?.start_date;
  if (!start) return null;
  const rows = await getSectionAttendanceRange(sectionId, start, todayIST(), yearId);
  return rows.filter((r) => r.total > 0 && (r.pct ?? 0) < 75).length;
});
// The class's present share on each of its last 30 marked days (migration 0825; empty until it is applied).
const classDaily = cache(async (sectionId: number) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("section_attendance_daily" as never, { p_section: sectionId, p_days: 30 } as never);
  if (error || !Array.isArray(data)) return [];
  return (data as { on_date: string; present: number; total: number }[]).map((r) => {
    const present = Number(r.present), total = Number(r.total);
    return { date: r.on_date, present, total, pct: total ? Math.round((present / total) * 1000) / 10 : 0 };
  });
});
// Marks by band this year, all subjects (the same view the Progress page reads).
const BANDS = ["A1", "A2", "B1", "B2", "C1", "C2", "D", "E"];
const classBands = cache(async (sectionId: number, yearId: number) => {
  const supabase = await createClient();
  const { data } = await exam(supabase).from("v_section_distribution").select("band, n").eq("section_id", sectionId).eq("academic_year_id", yearId);
  const agg = new Map<string, number>();
  for (const r of (data ?? []) as { band: string | null; n: number | null }[]) if (r.band) agg.set(r.band, (agg.get(r.band) ?? 0) + Number(r.n ?? 0));
  return BANDS.map((b) => ({ band: b, n: agg.get(b) ?? 0 }));
});

// ---------------------------------------------------------------- page
// lead: parts shown right under the title (a college position's panels, the Today strip)
export async function TeacherDashboard({ session, lead }: { session: Session; lead?: React.ReactNode }) {
  const { t } = await getT(session.school.edition);
  const scope = await getStaffScope();
  const myClass = scope.sectionMeta.find((m) => m.isClassTeacher) ?? null;
  const subjectSections = scope.sectionMeta.filter((m) => !m.isClassTeacher);
  const yr = scope.currentYearId ?? "";
  const higherEd = !!session.school.higherEd;
  const side = !higherEd; // leave and care plans are school-only, as before
  const fb = (h: number) => <div className="ct-card w-full" style={{ height: h }} />;

  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Home">
        {myClass ? (<>
          <Btn href={`/dashboard/progress?section=${myClass.id}&year=${yr}`}>{t("dashboard.ctaMyClass")}</Btn>
          <Btn href={`/dashboard/marks?section=${myClass.id}`} icon="exams">{t("dashboard.ctaEnterMarks")}</Btn>
          <Btn href={`/dashboard/attendance?section=${myClass.id}`} icon="attendance" kind="primary">{t("dashboard.ctaMarkAttendance")}</Btn>
        </>) : (<>
          <Btn href="/dashboard/announcements#new-notice" icon="new">{t("dashboard.ctaPostNotice")}</Btn>
          <Btn href="/dashboard/progress">{t("nav.progress")}</Btn>
          <Btn href="/dashboard/marks" icon="exams" kind="primary">{t("dashboard.ctaEnterMarks")}</Btn>
        </>)}
      </PageHead>
      {lead}

      <Suspense fallback={fb(132)}><SummaryCard myClass={myClass} yearId={scope.currentYearId} higherEd={higherEd} /></Suspense>

      {!higherEd && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="flex min-w-0 lg:col-span-8"><Suspense fallback={fb(200)}><MyDayCard /></Suspense></div>
          <div className="flex min-w-0 lg:col-span-4"><Suspense fallback={fb(200)}><ToDoCard /></Suspense></div>
        </div>
      )}

      {myClass && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="flex min-w-0 lg:col-span-8"><Suspense fallback={fb(300)}><MyClassCard section={myClass} yearId={scope.currentYearId} /></Suspense></div>
          <div className="flex min-w-0 lg:col-span-4"><Suspense fallback={fb(300)}><ClassTodayCard section={myClass} yr={yr} /></Suspense></div>
        </div>
      )}

      {(subjectSections.length > 0 || side) && (
        <div className="grid gap-5 lg:grid-cols-12">
          {subjectSections.length > 0 && (
            <div className={`flex min-w-0 ${side ? "lg:col-span-8" : "lg:col-span-12"}`}>
              <SectionsCard title={higherEd ? "Sections you teach" : t("dashboard.otherSubjects")} sections={subjectSections} yr={yr} cols={side ? 3 : 4} />
            </div>
          )}
          {side && (
            <div className={`grid min-w-0 content-start gap-5 ${subjectSections.length > 0 ? "lg:col-span-4" : "lg:col-span-12 lg:grid-cols-2"}`}>
              {!higherEd && <Suspense fallback={fb(180)}><LeaveCard /></Suspense>}
              {myClass && !higherEd && <Suspense fallback={null}><CarePlansCard /></Suspense>}
            </div>
          )}
        </div>
      )}

      {isScopedLead(session) && !higherEd && <DepartmentPanel session={session} />}   {/* colleges and universities: the department home leads the page (higher-ed-dashboard.tsx) */}
      {higherEd && <DutiesPanel />}

      <div className="grid gap-5 lg:grid-cols-2">
        <AnnouncementsPanel />
        <EventsPanel />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- summary
// Today's class present as a pixel grid (one square per student), then the work waiting.
async function SummaryCard({ myClass, yearId, higherEd }: { myClass: SectionMeta | null; yearId: number | null; higherEd: boolean }) {
  const [d, c, low] = await Promise.all([
    higherEd ? null : myDay(),
    myClass ? classSummary(myClass.id) : null,
    myClass && yearId ? below75(myClass.id, yearId) : null,
  ]);
  if (!d && !c) return null;
  const present = c && c.marked ? Math.max(0, c.size - c.absent.length) : 0;
  const attHref = myClass ? `/dashboard/attendance?section=${myClass.id}` : "/dashboard/attendance";
  return (
    <Card title="Summary">
      <div className="flex flex-wrap items-start gap-x-10 gap-y-5">
        {c && (
          <div className="min-w-0">
            <div className="ct-mlabel">Class {c.label} present today</div>
            <Link href={attHref} className={`ct-fig mt-2 mb-3 block text-[28px] ${c.marked ? "ct-fig-link" : "v-bad"}`}>
              {c.marked ? `${num(present)}/${num(c.size)}` : "Not marked"}
            </Link>
            {c.size > 0 && <PixelGrid done={present} total={c.size} label={`Class ${c.label} present today`} color={ATT_C} cols={Math.min(14, Math.max(8, Math.ceil(c.size / 3)))} />}
          </div>
        )}
        <div className="ct-metrics min-w-0 flex-1 gap-y-4">
          {d && <Metric label="Marks to enter" value={num(d.marks.length)} zero={!d.marks.length} href="/dashboard/marks" kind={d.marks.length ? "due" : undefined} />}
          {d && <Metric label="Homework to check" value={num(d.to_check)} zero={!d.to_check} href="/dashboard/homework" kind={d.to_check ? "due" : undefined} />}
          {c && low != null && <Metric label="Below 75%" value={num(low)} zero={!low} href={attHref} kind={low ? "bad" : undefined} />}
          {c && <Metric label="Absent today" value={c.marked ? num(c.absent.length) : "–"} zero={!c.marked || !c.absent.length} href={attHref} />}
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- my day
const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + (m || 0); };
function nowMin(): number {
  return toMin(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()));
}

// Periods as blocks on a time strip: the running period in full colour, the next one outlined, the rest a light tint.
function Strip({ periods, now, next, cover, lo, hi }: { periods: Period[]; now?: Period | null; next?: Period | null; cover?: boolean; lo: number; hi: number }) {
  const timed = periods.every((p) => p.start && p.end) && hi > lo;
  const t = nowMin();
  return (
    <div className={timed ? "relative h-[76px]" : "flex h-[76px] gap-1"}>
      {periods.map((p) => {
        const isNow = p === now, isNext = p === next, done = !!p.end && toMin(p.end) <= t && !isNow;
        const pos = timed ? { position: "absolute" as const, left: `calc(${((toMin(p.start!) - lo) / (hi - lo)) * 100}% + 2px)`, width: `calc(${((toMin(p.end!) - toMin(p.start!)) / (hi - lo)) * 100}% - 4px)`, top: 0, bottom: 0 } : { flex: "1 1 0" };
        const bg = isNow ? DAY_C : done ? "#f4f5f5" : "#fff"; // no light fills: now crimson, next outlined, others white or grey
        return (
          <div key={`${cover ? "c" : "p"}${p.period}`} className="min-w-0 overflow-hidden rounded-[8px] px-2.5 py-2"
            style={{ ...pos, background: bg, boxShadow: isNext ? `inset 0 0 0 2px ${DAY_C}` : undefined, color: isNow ? "#fff" : undefined }}
            title={`${p.subject ?? p.label}${p.section ? ` ${p.section}` : ""}${p.room ? ` ${p.room}` : ""}${p.start ? ` ${p.start}–${p.end ?? ""}` : ""}`}>
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-semibold">{p.subject ?? "—"}</span>
              {(isNow || isNext || cover) && <span className="ml-auto shrink-0 text-[11px] font-semibold">{isNow ? "Now" : isNext ? "Next" : "Cover"}</span>}
            </div>
            <div className={`truncate text-[12px] ${isNow ? "" : "text-[var(--ct-muted)]"}`}>{[p.section, p.room].filter(Boolean).join(" ") || p.label}</div>
            <div className={`truncate text-[12px] tabular-nums ${isNow ? "" : "text-[var(--ct-muted)]"}`}>{p.start ? p.start : p.label}</div>
          </div>
        );
      })}
    </div>
  );
}

async function MyDayCard() {
  const d = await myDay();
  if (!d) return <Card title="My day" href="/dashboard/schedule" className="w-full"><div className="ct-meta">No timetable yet</div></Card>;
  const { now, next } = currentOrNext(d.periods);
  const all = [...d.periods, ...d.substitutions].filter((p) => p.start && p.end);
  const lo = all.length ? Math.min(...all.map((p) => toMin(p.start!))) : 0;
  const hi = all.length ? Math.max(...all.map((p) => toMin(p.end!))) : 0;
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return (
    <Card title="My day" href="/dashboard/schedule" className="w-full"
      meta={next ? `Next ${next.subject ?? ""}${next.section ? ` ${next.section}` : ""} at ${next.start}` : undefined}>
      {d.periods.length || d.substitutions.length ? (
        <div className="-mx-1 overflow-x-auto px-1">
          <div className="min-w-[560px]">
            {d.periods.length > 0 && <Strip periods={d.periods} now={now} next={next} lo={lo} hi={hi} />}
            {d.substitutions.length > 0 && (
              <div className="mt-2">
                <div className="ct-mlabel mb-1.5">Substitution duty</div>
                <Strip periods={d.substitutions} cover lo={lo} hi={hi} />
              </div>
            )}
            {hi > lo && <div className="ct-meta mt-2 flex justify-between tabular-nums"><span>{hm(lo)}</span><span>{hm(hi)}</span></div>}
          </div>
        </div>
      ) : <div className="ct-meta">No periods today</div>}
    </Card>
  );
}

// Homework waiting to be checked, then each paper with marks still to enter (or sent back).
async function ToDoCard() {
  const d = await myDay();
  const marks = d?.marks ?? [];
  const items = [
    { key: "hw", label: "Homework to check", value: d?.to_check ?? 0, href: "/dashboard/homework", color: "var(--ct-bad)" },
    ...marks.map((m) => {
      const back = m.approval === "returned";
      const label = `${m.name} ${m.subject} ${m.section}`;
      return { key: `m${m.id}`, label, note: label, value: back ? Math.max(1, m.missing) : m.missing, text: back ? "Returned" : num(m.missing), href: `/dashboard/marks?assessment=${m.id}`, color: "var(--ct-bad)" };
    }),
  ];
  return (
    <Card title="To do" className="w-full">
      {items.every((i) => !i.value) ? <Clear title="All caught up" /> : <BarList label="Work waiting" items={items} />}
    </Card>
  );
}

// Leave left this year, one bar per leave type; Apply for leave in the head.
async function LeaveCard() {
  const d = await myDay();
  const leave = d?.leave ?? [];
  const top = Math.max(1, ...leave.map((l) => (l.paid ? l.allowed : l.taken)));
  return (
    <Card title="My leave" className="w-full" right={<Btn size={28} href="/dashboard/hr">Apply for leave</Btn>}>
      <BarList label="Leave left" color={LEAVE_C} max={top} empty="No leave types"
        items={leave.map((l) => ({ key: l.name, label: l.name, value: l.paid ? l.left : l.taken, text: l.paid ? `${num(l.left)} left` : `${num(l.taken)} taken`, note: l.paid ? `${l.name}: ${l.left} of ${l.allowed} left` : `${l.name}: ${l.taken} taken` }))} />
    </Card>
  );
}

// ---------------------------------------------------------------- my class
async function MyClassCard({ section, yearId }: { section: SectionMeta; yearId: number | null }) {
  const [days, bands] = await Promise.all([classDaily(section.id), yearId ? classBands(section.id, yearId) : []]);
  const present = days.reduce((a, x) => a + x.present, 0), total = days.reduce((a, x) => a + x.total, 0);
  const avg = total ? Math.round((present / total) * 1000) / 10 : 0;
  return (
    <Card title={`Class ${section.label}`} href={`/dashboard/progress?section=${section.id}&year=${yearId ?? ""}`} className="w-full">
      <div className="grid gap-8 md:grid-cols-[3fr_2fr]">
        <div className="min-w-0">
          <Metric label="Attendance, last 30 days" value={total ? fmtPct(avg) : "–"} zero={!total} size={24} kind={!total ? undefined : avg >= 90 ? "in" : avg < 75 ? "bad" : "neutral"} />
          <div className="mt-4">
            <AreaTrend label={`Class ${section.label} present each day`} color={ATT_C} format={(n) => `${Math.round(n)}%`} cap={100} height={140} empty="No attendance yet"
              points={days.map((x) => ({ label: short(x.date), value: x.pct, tip: `${short(x.date)} ${fmtPct(x.pct)} (${num(x.present)}/${num(x.total)})` }))} />
          </div>
        </div>
        <div className="min-w-0">
          <div className="ct-mlabel mb-2">Marks by band</div>
          <Columns label={`Class ${section.label} marks by band`} color={MARK_C} values height={140} empty="No marks yet"
            items={bands.map((b) => ({ key: b.band, label: b.band, value: b.n }))} />
        </div>
      </div>
    </Card>
  );
}

// What needs the class teacher today: leave requests, students at risk, fees overdue; who is absent; birthdays.
async function ClassTodayCard({ section, yr }: { section: SectionMeta; yr: number | string }) {
  const c = await classSummary(section.id);
  if (!c) return <Card title="Today in class" className="w-full"><div className="ct-meta">Nothing to show</div></Card>;
  const items = [
    { key: "leave", label: "Leave requests", value: c.leave_pending, href: "/dashboard/leave" },
    { key: "risk", label: "Students at risk", value: c.at_risk, href: `/dashboard/progress?section=${section.id}&year=${yr}` },
    { key: "fees", label: "Fees overdue", value: c.fee_defaulters },
  ];
  return (
    <Card title="Today in class" href={`/dashboard/attendance?section=${section.id}`} className="w-full">
      {items.every((i) => !i.value) ? <Clear title="Nothing waiting" /> : <BarList label="Waiting on the class teacher" color="var(--ct-bad)" items={items} />}
      {c.absent.length > 0 && (
        <div className="mt-5">
          <div className="ct-mlabel mb-2">Absent</div>
          <div className="flex flex-wrap gap-1.5">{c.absent.map((n) => <Chip key={n}>{n}</Chip>)}</div>
        </div>
      )}
      {c.birthdays.length > 0 && (
        <div className="mt-5">
          <div className="ct-mlabel mb-2">Birthdays this week</div>
          <div className="flex flex-wrap gap-1.5">{c.birthdays.map((b) => <Chip key={b.name + b.on} tone="link">{b.name} {short(b.on)}</Chip>)}</div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- sections and care plans
function SectionsCard({ title, sections, yr, cols }: { title: string; sections: SectionMeta[]; yr: number | string; cols: 3 | 4 }) {
  return (
    <Card title={title} className="w-full">
      <RowGrid cols={cols}>
        {sections.map((m) => (
          <Link key={m.id} href={`/dashboard/progress?section=${m.id}&year=${yr}${m.subjects[0] ? `&subject=${m.subjects[0].id}` : ""}`}
            className="block min-w-0 rounded-[8px] p-3 shadow-[inset_0_0_0_1px_var(--ct-line)] transition-colors hover:bg-[var(--ct-sunk)]">
            <div className="text-[22px] font-semibold leading-7 text-[var(--ct-text)]">{m.label}</div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {m.subjects.length ? m.subjects.map((s) => <Chip key={s.id}>{s.name}</Chip>) : <span className="ct-meta">No subjects</span>}
            </div>
          </Link>
        ))}
      </RowGrid>
    </Card>
  );
}

// The class teacher's view of health (0260): only the emergency care plans of their own class. No medical history.
async function CarePlansCard() {
  const rows = await getClassCarePlans();
  if (!rows.length) return null;
  return (
    <Card title="Care plans" className="w-full">
      <div aria-label="Care plans in my class">
        {rows.map((r) => (
          <RowBlock key={r.student_id} name={r.student_name} faceSize={32}
            chips={<>
              {r.plans.map((p, i) => <Chip key={i} tone="bad" title={p.instruction ?? undefined}>{p.name}</Chip>)}
              {r.allergies && <Chip tone="bad" title={`Allergies: ${r.allergies}`}>Allergy</Chip>}
              {r.blood_group && <Chip title="Blood group">{r.blood_group}</Chip>}
            </>}
            code={r.plans.some((p) => p.instruction) || r.allergies ? (
              <span className="flex flex-col gap-0.5">
                {r.allergies && <span>Allergies: {r.allergies}</span>}
                {r.plans.filter((p) => p.instruction).map((p, i) => <span key={i}>{p.name}: {p.instruction}</span>)}
              </span>
            ) : undefined}
            actions={<EmergencyCardButton studentId={r.student_id} label="Emergency card" />} />
        ))}
      </div>
    </Card>
  );
}
