import { chosenChildCookie } from "@/lib/chosen-child-server";
import { exam } from "@/lib/exam-db";
import { guardTab } from "@/lib/access";
import { getCurrentYear, getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { getStaffScope } from "@/lib/data/scope";
import { getMyChildren } from "@/lib/data/analytics";
import { FamilyCards } from "@/components/report-cards/desk";
import { ReportCardsDesk, PlacePicker, type DeskRow, type AreaOpt } from "@/components/report-cards/staff-desk";
import { Btn, Empty, PageHead } from "@/ui/parts";
import { higherWords } from "@/i18n/translate";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const BASE_PATH = "/dashboard/report-cards";

export default async function ReportCardsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE_PATH);
  if (denied) return denied;
  const [session, year, sp] = await Promise.all([getSession(), getCurrentYear(), searchParams]);
  if (!session || !year) return <EmptyState art="error" title={higherWords("No school year is open yet", session?.school.edition)} hint="The office starts the new year on the Promotion page." />;
  const supabase = await createClient();

  // ---------- parents and students: published cards ----------
  if (session.role === "guardian" || session.role === "student") {
    const chosen = await chosenChildCookie(); const kids = (session.role === "guardian" ? await getMyChildren() : []).sort((a, b) => Number(b.id === chosen) - Number(a.id === chosen));
    const ids = session.role === "guardian" ? kids.map((k) => k.id) : session.studentId ? [session.studentId] : [];
    const { data } = await exam(supabase).from("report_card" as never).select("id, student_id, term, snapshot, verify_token, published_at")
      .in("student_id", ids.length ? ids : [0]).eq("status", "published").order("published_at", { ascending: false }).limit(100);
    const cards = ((data ?? []) as unknown as { id: number; student_id: number; term: number; snapshot: Record<string, unknown>; verify_token: string; published_at: string }[]);
    return (
      <div className="space-y-4">
        <PageHeader title="Report cards" description="Download a copy." />
        {cards.length === 0
          ? <EmptyState art="no-marks" title="No report cards yet" hint={higherWords("Report cards show here once the school publishes them. You'll be notified.", session.school.edition)} />
          : <FamilyCards cards={cards.map((c) => ({ id: c.id, studentId: c.student_id, snapshot: c.snapshot, token: c.verify_token, publishedAt: c.published_at.slice(0, 10).split("-").reverse().join("/") }))} />}
      </div>
    );
  }

  // ---------- staff ----------
  const scope = await getStaffScope();
  const sections = scope.isAdmin
    ? scope.sections.map((s) => ({ id: s.id, label: `${s.class_name}-${s.name}`, level: s.class_level }))
    : scope.sectionMeta.filter((m) => m.isClassTeacher).map((m) => ({ id: m.id, label: m.label, level: m.classLevel }));
  sections.sort((a, b) => a.level - b.level || a.label.localeCompare(b.label));
  if (!sections.length) return (<div><PageHead title="Report cards" /><Empty icon="classes" title="No sections to show" line="Class teachers and the office prepare report cards." /></div>);
  const sectionId = Number(one(sp.section)) || sections[0].id;
  const section = sections.find((s) => s.id === sectionId) ?? sections[0];

  const { data: schemeId } = await supabase.rpc("report_scheme_for" as never, { p_section: section.id, p_year: year.id } as never);
  const bare = (body: React.ReactNode) => <div><PageHead title="Report cards" /><PlacePicker sections={sections} sectionId={section.id} terms={[]} term={0} />{body}</div>;
  if (!schemeId) {
    return bare(<Empty icon="exams" title={`No report card scheme for ${section.label} yet`} line={session.staffRole === "office" ? undefined : "Ask the office to choose a scheme for this class."}
      action={session.staffRole === "office" ? <Btn kind="primary" href="/dashboard/settings/report-cards">Choose a scheme</Btn> : undefined} />);
  }

  const [termsRes, areasRes, lockRes] = await Promise.all([
    exam(supabase).from("report_scheme_term" as never).select("term, name").eq("scheme_id", schemeId as unknown as number).order("term"),
    exam(supabase).from("report_coscholastic_area" as never).select("id, name, grades").eq("scheme_id", schemeId as unknown as number).order("sort"),
    exam(supabase).from("report_lock" as never).select("term").eq("section_id", section.id).eq("academic_year_id", year.id),
  ]);
  const terms = ((termsRes.data ?? []) as unknown as { term: number; name: string }[]);
  const termTabs = [...terms, { term: 0, name: "Year-end result" }];
  const t = (() => { const v = Number(one(sp.term)); return termTabs.some((x) => x.term === v) ? v : terms[0]?.term ?? 0; })();
  const locked = new Set(((lockRes.data ?? []) as unknown as { term: number }[]).map((l) => l.term));
  const termLocked = t === 0 ? terms.every((x) => locked.has(x.term)) : locked.has(t);

  const reportRes = await supabase.rpc("compute_report" as never, { p_section: section.id, p_year: year.id, p_term: t } as never);
  const ids = ((reportRes.data ?? []) as unknown as { student_id: number }[]).map((r) => r.student_id);
  const inIds = ids.length ? ids : [0];
  const [cardsRes, gradesRes, remarksRes, attRes] = await Promise.all([
    exam(supabase).from("report_card" as never).select("id, student_id, published_at").eq("section_id", section.id).eq("academic_year_id", year.id).eq("term", t).eq("status", "published"),
    exam(supabase).from("report_coscholastic_grade" as never).select("student_id, area_id, grade, updated_at").eq("academic_year_id", year.id).eq("term", t === 0 ? -1 : t).in("student_id", inIds).limit(5000),
    exam(supabase).from("report_remark" as never).select("student_id, remark, result_text, updated_at").eq("academic_year_id", year.id).eq("term", t).in("student_id", inIds),
    exam(supabase).from("report_attendance" as never).select("student_id, present, working").eq("academic_year_id", year.id).eq("term", t).in("student_id", inIds),
  ]);
  if (reportRes.error) return bare(<Empty art="error" title="Could not prepare report cards" line={reportRes.error.message} />);
  const published = new Map(((cardsRes.data ?? []) as unknown as { id: number; student_id: number; published_at: string }[]).map((c) => [c.student_id, c]));
  const grades = (gradesRes.data ?? []) as unknown as { student_id: number; area_id: number; grade: string; updated_at: string }[];
  const remarks = new Map(((remarksRes.data ?? []) as unknown as { student_id: number; remark: string; result_text: string | null; updated_at: string }[]).map((r) => [r.student_id, r]));
  // something entered after the card was published (publish again to include it)
  const changedAfter = (sid: number) => {
    const card = published.get(sid);
    if (!card) return false;
    const last = [remarks.get(sid)?.updated_at, ...grades.filter((g) => g.student_id === sid).map((g) => g.updated_at)].filter(Boolean) as string[];
    return last.some((x) => x > card.published_at);
  };
  const att = new Map(((attRes.data ?? []) as unknown as { student_id: number; present: number; working: number }[]).map((a) => [a.student_id, a]));
  const rows: DeskRow[] = ((reportRes.data ?? []) as unknown as { student_id: number; report: Record<string, unknown> }[]).map((r) => ({
    studentId: r.student_id, report: r.report,
    published: published.get(r.student_id) ? { id: published.get(r.student_id)!.id, at: published.get(r.student_id)!.published_at, changed: changedAfter(r.student_id) } : null,
    grades: Object.fromEntries(grades.filter((g) => g.student_id === r.student_id).map((g) => [g.area_id, g.grade])),
    remark: remarks.get(r.student_id)?.remark ?? "", resultText: remarks.get(r.student_id)?.result_text ?? "",
    present: att.get(r.student_id)?.present?.toString() ?? "", working: att.get(r.student_id)?.working?.toString() ?? "",
  }));
  const areas: AreaOpt[] = ((areasRes.data ?? []) as unknown as AreaOpt[]);

  return (
    <ReportCardsDesk key={`${section.id}-${t}`} place={{ sections: sections.map((x) => ({ id: x.id, label: x.label })), sectionId: section.id, terms: termTabs.map((x) => ({ ...x, locked: locked.has(x.term) })), term: t }}
      termLocked={termLocked} canUnlock={session.staffRole === "office"} rows={rows} areas={t === 0 ? [] : areas} isFinal={t === 0} verifyBase={`https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/`} />
  );
}
