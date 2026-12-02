import Link from "@/components/ui/hover-link";
import { getSession } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { Card, CardBody } from "@/components/ui/card";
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
import { StartYearCard, YearSwitchChecklist } from "@/components/promotion/start-year";
import { numParam } from "@/lib/utils";
import { guardTab } from "@/lib/access";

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

  if (!isOffice && !canSummary) {
    return (<div><PageHeader title={t("nav.promotion")} /><EmptyState art="no-access" title={t("common.noAccess")} /></div>);
  }

  const canStart = isOffice || staffRole === "principal";
  // "Start the new year" checklist screen (0802)
  if (sp.start === "1" && canStart) {
    const check = await getYearSwitchCheck();
    return (
      <div>
        <PageHeader title="Start the new year" description="Check what is ready, then make the next year the current one for everyone." />
        <p className="mb-4 text-[13px]"><Link prefetch={false} href="/dashboard/promotion" className="font-medium text-[#0F6CBD] hover:underline">Back to promotion</Link></p>
        {check ? <YearSwitchChecklist check={check} canStart={canStart} /> : <EmptyState art="no-access" title={t("common.noAccess")} />}
      </div>
    );
  }
  const yearCheck = canStart ? await getYearSwitchCheck() : null;

  const { from, to } = await getPromotionYears();
  if (!from) {
    return (<div><PageHeader title={t("nav.promotion")} /><EmptyState art="no-next-year" title={t("x.noNextYear")} hint={t("x.noNextYearHint")} /></div>);
  }
  // No next session yet → office creates one here before promoting.
  if (!to) {
    if (!isOffice) {
      return (<div><PageHeader title={t("nav.promotion")} /><EmptyState art="no-next-year" title={t("x.noNextYear")} hint={t("x.noNextYearHint")} /></div>);
    }
    const base = parseInt(from.name.slice(0, 4), 10);
    const y = (Number.isFinite(base) ? base : new Date().getUTCFullYear()) + 1;
    return (
      <div>
        <PageHeader title={t("nav.promotion")} description={t("x.newSessionHint")} />
        {yearCheck && <StartYearCard check={yearCheck} />}
        <NewSessionForm name={`${y}-${String((y + 1) % 100).padStart(2, "0")}`} start={`${y}-04-01`} end={`${y + 1}-03-31`} />
      </div>
    );
  }

  // ---- Principal / class teacher: recommend and approve (schools), then the outcome summary ----
  if (!isOffice) {
    const school = session?.school.edition === "school";
    const [rows, flow] = await Promise.all([
      getPromotionSummary(to.id),
      !school ? Promise.resolve(null)
        : staffRole === "principal" ? principalRecs(to.id).then((g) => <PrincipalApprovals groups={g} />)
        : ctRecs(from.id, to.id, to.name),
    ]);
    return (
      <div>
        <PageHeader title={t("nav.promotion")} description={school
          ? (staffRole === "principal" ? `Approve the class teachers' recommendations for ${to.name}. The office then moves each class.` : `Recommend your class's outcomes for ${to.name}.`)
          : t("x.promotionSummaryDesc", { from: from.name, to: to.name })} />
        {yearCheck && <StartYearCard check={yearCheck} />}
        {flow && <div className="mb-6">{flow}</div>}
        <PromotionSummary rows={rows} toYearName={to.name} />
      </div>
    );
  }

  // ---- Office: promotion console ----
  const classes = await getPromotableClasses(from.id, to.id);
  const selectedId = numParam(sp.class);
  const selected = classes.find((c) => c.id === selectedId) ?? null;

  let console_: React.ReactNode = null;
  if (selected) {
    const higherEd = !!session?.school.higherEd;
    // schools: class XII passes out here; colleges and universities graduate through Graduation, and their next class is the
    // programme's next year (several programme years can share a level number)
    const graduating = !higherEd && selected.level >= 12;
    const [roster, same, next] = await Promise.all([
      getPromotionRoster(from.id, to.id, selected.id),
      getSectionsOfClass(selected.id),
      graduating ? Promise.resolve({ sections: [], finalYear: false }) : getNextClassSections(selected.id, higherEd),
    ]);
    console_ = (
      <>
        {next.finalYear && (
          <p className="mb-3 text-[13px] text-ink-700">This is the programme&apos;s final year: its students finish through Graduation. Mark here only students kept back or leaving.</p>
        )}
        <PromotionConsole
          fromYear={from.id} toYear={to.id} toYearName={to.name}
          className={selected.name} roster={roster}
          sameSections={same} nextSections={next.sections}
          graduating={graduating} finalYear={next.finalYear}
        />
      </>
    );
  }

  return (
    <div>
      <PageHeader title={t("nav.promotion")} description={t("x.promotionConsoleDesc", { from: from.name, to: to.name })} />
      {yearCheck && <StartYearCard check={yearCheck} />}
      {session?.school.edition === "school" && (
        <p className="mb-4 text-[13px] text-ink-700">Where a class teacher has recommended outcomes, a student can be moved only after the principal approves, and only to the approved outcome.</p>
      )}

      <Card className="mb-5">
        <CardBody>
          <div className="t-label mb-2">{t("x.pickClass")}</div>
          <div className="flex flex-wrap gap-2">
            {classes.map((c) => {
              const active = c.id === selectedId;
              const allDone = c.promoted >= c.students && c.students > 0;
              return (
                <Link prefetch={false} key={c.id} href={`/dashboard/promotion?class=${c.id}`}
                  className={`rounded-sm border px-3 py-2 text-[13px] transition-colors ${active ? "border-gold-500 bg-gold-100 text-ink-900" : "border-hair bg-surface text-ink-700 hover:border-gold-500 hover:bg-gold-100"}`}>
                  <span className="font-semibold">{t("common.class")} {c.name}</span>
                  <span className="ml-2 tabular text-muted">{c.students}</span>
                  {allDone && <span className="ml-2 rounded-xs bg-up-soft px-1.5 py-0.5 text-[11px] font-semibold text-up">✓</span>}
                </Link>
              );
            })}
          </div>
        </CardBody>
      </Card>

      {console_ ?? <EmptyState art="pick-student" title={t("x.pickClassTitle")} hint={t("x.pickClassHint")} />}
    </div>
  );
}

// The class teacher's own class with any recommendations already sent (0252).
async function ctRecs(fromYear: number, toYear: number, toYearName: string) {
  const scope = await getStaffScope();
  const mine = scope.sectionMeta.find((m) => m.isClassTeacher);
  if (!mine) return null;
  const supabase = await createClient();
  const [{ data: enr }, { data: recs }, { data: sec }] = await Promise.all([
    supabase.from("student_enrollment").select("student_id, roll_no, student:student_id(full_name, status)").eq("section_id", mine.id).eq("academic_year_id", fromYear),
    supabase.schema("acad" as never).from("promotion_recommendation" as never).select("id, student_id, outcome, remark, status, decision_note").eq("section_id", mine.id).eq("to_year_id", toYear),
    supabase.from("section").select("class:class_id(level)").eq("id", mine.id).maybeSingle(),
  ]);
  const recBy = new Map(((recs ?? []) as unknown as { id: number; student_id: number; outcome: RecRow["outcome"]; remark: string | null; status: RecRow["status"]; decision_note: string | null }[]).map((r) => [r.student_id, r]));
  const rows: RecRow[] = ((enr ?? []) as unknown as { student_id: number; roll_no: number | null; student: { full_name: string; status: string | null } | null }[])
    .filter((e) => (e.student?.status ?? "active") === "active")
    .map((e) => {
      const r = recBy.get(e.student_id);
      return { studentId: e.student_id, name: e.student?.full_name ?? "—", roll: e.roll_no, recId: r?.id ?? null, outcome: r?.outcome ?? null, remark: r?.remark ?? null, status: r?.status ?? null, note: r?.decision_note ?? null };
    })
    .sort((a, b) => (a.roll ?? 9999) - (b.roll ?? 9999) || a.name.localeCompare(b.name));
  if (!rows.length) return null;
  const level = Number((sec as unknown as { class: { level: number } | null } | null)?.class?.level ?? 0);
  return <RecommendForm fromYear={fromYear} toYear={toYear} toYearName={toYearName} classLabel={mine.label} rows={rows} graduating={level >= 12} />;
}

// Every class's recommendations for the principal, grouped by class (0252).
async function principalRecs(toYear: number): Promise<ClassRecs[]> {
  const supabase = await createClient();
  const { data } = await supabase.schema("acad" as never).from("promotion_recommendation" as never)
    .select("id, outcome, remark, status, student_id, section_id, recommended_by")
    .eq("to_year_id", toYear);
  const recRows = (data ?? []) as unknown as object[];
  await Promise.all([attach(supabase, recRows, "student_id", "student", "student", "full_name"), attach(supabase, recRows, "section_id", "section", "section", "name, class:class_id(name, level)"),
    attach(supabase, recRows, "recommended_by", "by", "staff", "full_name")]);
  const groups = new Map<string, ClassRecs & { level: number }>();
  for (const r of (data ?? []) as unknown as { id: number; outcome: ClassRecs["rows"][number]["outcome"]; remark: string | null; status: ClassRecs["rows"][number]["status"];
    student: { full_name: string } | null; section: { name: string; class: { name: string; level: number } | null } | null; by: { full_name: string } | null }[]) {
    const label = `${r.section?.class?.name ?? ""}-${r.section?.name ?? ""}`;
    const g = groups.get(label) ?? { classLabel: label, level: r.section?.class?.level ?? 0, rows: [] };
    g.rows.push({ id: r.id, name: r.student?.full_name ?? "—", outcome: r.outcome, remark: r.remark, status: r.status, by: r.by?.full_name ?? null });
    groups.set(label, g);
  }
  return [...groups.values()].sort((a, b) => a.level - b.level || a.classLabel.localeCompare(b.classLabel))
    .map((g) => ({ classLabel: g.classLabel, rows: g.rows.sort((a, b) => a.name.localeCompare(b.name)) }));
}
