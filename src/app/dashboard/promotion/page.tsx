import { getSession } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { PromotionConsole } from "@/components/promotion/promotion-console";
import { PromotionSummary } from "@/components/promotion/promotion-summary";
import { NewSessionForm } from "@/components/promotion/new-session-form";
import { RecommendForm, PrincipalApprovals, type RecRow, type ClassRecs } from "@/components/promotion/promotion-approvals";
import { getStaffScope } from "@/lib/data/scope";
import { createClient } from "@/lib/supabase/server";
import { attach } from "@/lib/acad-db";
import {
  getPromotionYears, getPromotableClasses, getPromotionRoster, getPromotionSummary, getSectionsOfClass, getNextClassSections, getYearSwitchCheck,
} from "@/lib/data/promotion";
import { StartYearLink, StartedLine, YearSwitchChecklist } from "@/components/promotion/start-year";
import { numParam } from "@/lib/utils";
import { guardTab } from "@/lib/access";
import { seesMoney } from "@/lib/money";
import { PromotionRun, PromotionRulesCard, type ProgOpt, type YearClass, type RunInfo } from "@/components/promotion/promotion-rules";
import type { PromRule, TimeLimit } from "@/app/dashboard/promotion/actions";
import { Figures } from "@/components/lead/figures";
import { None, PanelButton, Records } from "@/components/student/record-list";
import { State } from "@/components/student/records";
import { Empty, PageHead, Tabs } from "@/ui/parts";
import { Bar } from "@/ui/kit";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function PromotionPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/promotion");
  if (denied) return denied;
  const sp = await searchParams;
  const { t } = await getDashT();
  const session = await getSession();
  const staffRole = session?.staffRole;
  const isOffice = staffRole === "office";
  const canSummary = staffRole === "principal" || session?.isClassTeacher;
  // colleges and universities (0941): the office, the head and the Controller of Examinations run promotion from results
  const he = !!session?.school.higherEd;
  const supa = await createClient();
  const gradAdmin = he ? ((await supa.rpc("grad_access" as never)).data as unknown as { admin?: boolean } | null)?.admin === true : false;

  if (!isOffice && !canSummary && !gradAdmin) return <><PageHead title="Promotion" /><Empty icon="students" title={t("common.noAccess")} /></>;

  const canStart = isOffice || staffRole === "principal";
  const home = "/dashboard/promotion", yearCheck = canStart ? await getYearSwitchCheck() : null;
  // a principal sees how many bills are open, not the amount
  if (yearCheck?.facts && session && !seesMoney(session)) yearCheck.facts.fees.open_amount = null;
  // "Start the new year" checklist screen (0802)
  if (sp.start === "1" && canStart) {
    const back = { href: home, label: "Promotion" };
    return yearCheck ? <YearSwitchChecklist check={yearCheck} canStart={canStart} back={back} /> : <><PageHead title="Start the new year" back={back} /><Empty icon="calendar" title={t("common.noAccess")} /></>;
  }

  const { from, to } = await getPromotionYears();
  // No next session yet: the office creates one here before promoting.
  if (!from || !to) {
    const base = parseInt(from?.name.slice(0, 4) ?? "", 10), y = (Number.isFinite(base) ? base : new Date().getUTCFullYear()) + 1;
    return (
      <>
        <PageHead title="Promotion" /><StartedLine check={yearCheck} />
        {from && isOffice ? <NewSessionForm name={`${y}-${String((y + 1) % 100).padStart(2, "0")}`} start={`${y}-04-01`} end={`${y + 1}-03-31`} /> : <Empty icon="calendar" title={t("x.noNextYear")} line={t("x.noNextYearHint")} />}
      </>
    );
  }

  // ---- Office: one class, moved by hand ----
  const classId = isOffice ? numParam(sp.class) : null;
  const classes = isOffice && (classId || !gradAdmin || sp.view === "hand") ? await getPromotableClasses(from.id, to.id) : [];
  const selected = classes.find((c) => c.id === classId);
  if (selected) {
    // schools: class XII passes out here; colleges and universities graduate through Graduation, and their next class is the
    // programme's next year (several programme years can share a level number)
    const graduating = !he && selected.level >= 12;
    const [roster, same, next] = await Promise.all([
      getPromotionRoster(from.id, to.id, selected.id), getSectionsOfClass(selected.id),
      graduating ? Promise.resolve({ sections: [], finalYear: false }) : getNextClassSections(selected.id, he),
    ]);
    return (
      <>
        <PageHead title={he ? selected.name : `Class ${selected.name}`} back={{ href: he && gradAdmin ? `${home}?view=hand` : home, label: "Promotion" }} />
        <PromotionConsole key={selected.id} fromYear={from.id} toYear={to.id} className={selected.name} roster={roster} sameSections={same} nextSections={next.sections} graduating={graduating} finalYear={next.finalYear} />
      </>
    );
  }

  // ---- Colleges and universities: from results; the office can also move a class by hand, the head reads the outcomes ----
  const second = isOffice ? { key: "hand", label: "Move by hand" } : canSummary ? { key: "outcomes", label: "Outcomes" } : null;
  if (gradAdmin && !(second && sp.view === second.key)) {
    const d = await heRun(to.id);
    return (
      <>
        <PageHead title={`Promotion to ${to.name}`}><StartYearLink check={yearCheck} /><PanelButton kind="secondary" label="Promotion rules"><PromotionRulesCard programmes={d.programmes} rules={d.rules} limits={d.limits} /></PanelButton></PageHead>
        {second && <Views second={second} now="" />}
        <PromotionRun classes={d.classes} runs={d.runs} fromYear={from.id} toYear={to.id} initialClass={numParam(sp.run_class) ?? undefined} />
      </>
    );
  }
  const head = <><PageHead title={`Promotion to ${to.name}`}><StartYearLink check={yearCheck} /></PageHead>{gradAdmin && second && <Views second={second} now={second.key} />}</>;

  // ---- Office: the classes and how far each is ----
  if (isOffice) {
    const left = classes.reduce((n, c) => n + Math.max(0, c.students - c.promoted), 0);
    return (
      <>
        {head}
        <Figures items={[{ title: "Classes done", value: classes.filter((c) => c.students > 0 && c.promoted >= c.students).length, word: `/${classes.length}` }, { title: "Students left", value: left, bad: left > 0 }]} />
        <Records art="no-students" label="Classes" search="Class" none="No classes with students this year." columns={[{ label: "Class" }, { label: "Students", align: "right", width: "14%" }, { label: "Moved", align: "right", width: "14%" }, { label: "Done", width: "26%" }]}
          rows={classes.map((c) => ({ id: c.id, name: c.name, find: c.name, href: `${home}?class=${c.id}`, cells: [he ? c.name : `Class ${c.name}`, c.students, c.promoted, c.students > 0 && c.promoted >= c.students ? <State key="d" kind="ok" word="Done" /> : <Bar key="d" pct={c.students ? (100 * c.promoted) / c.students : 0} label={`${c.promoted} of ${c.students} moved`} />] }))} />
        {!he && <p className="mt-4 text-[13px] text-[var(--ct-muted)]">Students move only after the principal approves the class teacher&apos;s recommended outcome.</p>}
      </>
    );
  }

  // ---- Principal / class teacher: recommend and approve (schools), then the outcomes ----
  const [rows, flow] = await Promise.all([
    getPromotionSummary(to.id),
    he ? Promise.resolve(null) : staffRole === "principal" ? principalRecs(to.id).then((g) => <PrincipalApprovals groups={g} />) : ctRecs(from.id, to.id),
  ]);
  return <>{head}{flow}<PromotionSummary rows={rows} title={flow ? "Outcomes by class" : undefined} /></>;
}

const Views = ({ second, now }: { second: { key: string; label: string }; now: string }) => (
  <Tabs label="Promotion" items={[{ href: "/dashboard/promotion", label: "From results", active: !now }, { href: `/dashboard/promotion?view=${second.key}`, label: second.label, active: now === second.key }]} />
);

// The class teacher's own class with any recommendations already sent (0252).
async function ctRecs(fromYear: number, toYear: number) {
  const scope = await getStaffScope();
  const mine = scope.sectionMeta.find((m) => m.isClassTeacher);
  if (!mine) return null;
  const supabase = await createClient();
  const [{ data: enr }, { data: recs }, { data: sec }] = await Promise.all([
    supabase.from("student_enrollment").select("student_id, roll_no, student:student_id(full_name, status, photo_path, gender)").eq("section_id", mine.id).eq("academic_year_id", fromYear),
    supabase.schema("acad" as never).from("promotion_recommendation" as never).select("id, student_id, outcome, remark, status, decision_note").eq("section_id", mine.id).eq("to_year_id", toYear),
    supabase.from("section").select("class:class_id(level)").eq("id", mine.id).maybeSingle(),
  ]);
  const recBy = new Map(((recs ?? []) as unknown as { id: number; student_id: number; outcome: RecRow["outcome"]; remark: string | null; status: RecRow["status"]; decision_note: string | null }[]).map((r) => [r.student_id, r]));
  const rows: RecRow[] = ((enr ?? []) as unknown as { student_id: number; roll_no: number | null; student: { full_name: string; status: string | null; photo_path: string | null; gender: string | null } | null }[])
    .filter((e) => (e.student?.status ?? "active") === "active")
    .map((e) => {
      const r = recBy.get(e.student_id);
      return { studentId: e.student_id, name: e.student?.full_name ?? "", photo: e.student?.photo_path ?? null, gender: e.student?.gender ?? null, roll: e.roll_no, recId: r?.id ?? null, outcome: r?.outcome ?? null, remark: r?.remark ?? null, status: r?.status ?? null, note: r?.decision_note ?? null };
    })
    .sort((a, b) => (a.roll ?? 9999) - (b.roll ?? 9999) || a.name.localeCompare(b.name));
  if (!rows.length) return null;
  const level = Number((sec as unknown as { class: { level: number } | null } | null)?.class?.level ?? 0);
  return <RecommendForm fromYear={fromYear} toYear={toYear} classLabel={mine.label} rows={rows} graduating={level >= 12} />;
}

// Every class's recommendations for the principal, grouped by class (0252).
async function principalRecs(toYear: number): Promise<ClassRecs[]> {
  const supabase = await createClient();
  const { data } = await supabase.schema("acad" as never).from("promotion_recommendation" as never)
    .select("id, outcome, remark, status, student_id, section_id, recommended_by")
    .eq("to_year_id", toYear);
  const recRows = (data ?? []) as unknown as object[];
  await Promise.all([attach(supabase, recRows, "student_id", "student", "student", "full_name, photo_path, gender"), attach(supabase, recRows, "section_id", "section", "section", "name, class:class_id(name, level)"),
    attach(supabase, recRows, "recommended_by", "by", "staff", "full_name")]);
  const groups = new Map<string, ClassRecs & { level: number }>();
  for (const r of (data ?? []) as unknown as { id: number; outcome: ClassRecs["rows"][number]["outcome"]; remark: string | null; status: ClassRecs["rows"][number]["status"];
    student: { full_name: string; photo_path: string | null; gender: string | null } | null; section: { name: string; class: { name: string; level: number } | null } | null; by: { full_name: string } | null; recommended_by: number | null }[]) {
    const label = `${r.section?.class?.name ?? ""}-${r.section?.name ?? ""}`;
    const g = groups.get(label) ?? { classLabel: label, level: r.section?.class?.level ?? 0, rows: [] };
    g.rows.push({ id: r.id, name: r.student?.full_name ?? "", photo: r.student?.photo_path ?? null, gender: r.student?.gender ?? null, outcome: r.outcome, remark: r.remark, status: r.status, byId: r.recommended_by, by: r.by?.full_name ?? null });
    groups.set(label, g);
  }
  return [...groups.values()].sort((a, b) => a.level - b.level || a.classLabel.localeCompare(b.classLabel))
    .map((g) => ({ classLabel: g.classLabel, rows: g.rows.sort((a, b) => a.name.localeCompare(b.name)) }));
}

// Colleges and universities (0941): promotion rules and the run from results, for the office, the head and the exam cell.
async function heRun(toYear: number) {
  const supabase = await createClient();
  const acadDb = supabase.schema("acad" as never);
  const [{ data: progs }, { data: cls }, { data: rules }, { data: limits }, { data: runs }] = await Promise.all([
    supabase.from("programme" as never).select("id, code, name, years").order("code"),
    supabase.from("class").select("id, name, programme_id, year_no" as "id").not("programme_id" as never, "is", null).order("name"),
    acadDb.from("promotion_rule" as never).select("id, programme_id, year_no, min_credits, max_backlogs, must_clear_year"),
    acadDb.from("programme_time_limit" as never).select("programme_id, max_years, warn_months"),
    acadDb.from("promotion_run" as never).select("id, class_id, status").eq("to_year_id", toYear),
  ]);
  const programmes = ((progs ?? []) as unknown as { id: number; code: string; name: string; years: number | null }[]).map((p): ProgOpt => ({ id: p.id, label: `${p.code} ${p.name}`, years: p.years }));
  const years = new Map(programmes.map((p) => [p.id, p.years]));
  // programme years that have a next year (a final year finishes through Graduation)
  const classes: YearClass[] = ((cls ?? []) as unknown as { id: number; name: string; programme_id: number; year_no: number | null }[])
    .filter((c) => c.year_no != null && (years.get(c.programme_id) == null || c.year_no < (years.get(c.programme_id) as number)))
    .map((c) => ({ id: c.id, label: c.name, programme_id: c.programme_id, year_no: c.year_no as number }));
  return { programmes, classes, runs: (runs ?? []) as unknown as RunInfo[], rules: (rules ?? []) as unknown as PromRule[], limits: (limits ?? []) as unknown as TimeLimit[] };
}
