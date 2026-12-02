import { Suspense } from "react";
import Link from "@/components/ui/hover-link";
import { type Session } from "@/lib/session";
import { getT } from "@/i18n/server";
import { getStaffScope } from "@/lib/data/scope";
import { StudentsIcon, ProgressIcon, AttendanceIcon, MarksIcon, AnnounceIcon } from "@/components/icons";
import { DashHeader, AnnouncementsPanel, EventsPanel, QuickLinks, NAV_COLOR, ActionButtons } from "@/components/dashboards/parts";
import type { NavRole } from "@/lib/nav";
import { isScopedLead } from "@/lib/roles";
import { DepartmentPanel } from "@/components/dashboards/department-panel";
import { DutiesPanel } from "@/components/dashboards/duties-panel";
import { MyDayPanel, ClassSummaryPanel, PanelSkeleton } from "@/components/dashboards/home-panels";
import { CarePlansPanel } from "@/components/medical/care-plans";

// One unified teacher portal: own class (full access) + subject-only sections.
// lead: parts shown right under the greeting (a college position's panels, the Today strip)
export async function TeacherDashboard({ session, lead }: { session: Session; lead?: React.ReactNode }) {
  const { t } = await getT(session.school.edition);
  const scope = await getStaffScope();
  const myClass = scope.sectionMeta.find((m) => m.isClassTeacher) ?? null;
  const subjectSections = scope.sectionMeta.filter((m) => !m.isClassTeacher);
  const yr = scope.currentYearId ?? "";

  const classActions = myClass ? [
    { href: `/dashboard/progress?section=${myClass.id}&year=${yr}`, path: "/dashboard/progress", icon: ProgressIcon, label: t("nav.progress") },
    { href: `/dashboard/attendance?section=${myClass.id}`, path: "/dashboard/attendance", icon: AttendanceIcon, label: t("nav.attendance") },
    { href: `/dashboard/marks?section=${myClass.id}`, path: "/dashboard/marks", icon: MarksIcon, label: t("nav.marks") },
    { href: `/dashboard/students?section=${myClass.id}`, path: "/dashboard/students", icon: StudentsIcon, label: t("nav.students") },
  ] : [];

  return (
    <div>
      <DashHeader name={session.fullName} />
      {lead}
      <ActionButtons actions={myClass ? [
        { href: `/dashboard/attendance?section=${myClass.id}`, label: t("dashboard.ctaMarkAttendance"), icon: AttendanceIcon },
        { href: `/dashboard/marks?section=${myClass.id}`, label: t("dashboard.ctaEnterMarks"), icon: MarksIcon },
        { href: `/dashboard/progress?section=${myClass.id}&year=${yr}`, label: t("dashboard.ctaMyClass"), icon: ProgressIcon },
      ] : [
        { href: "/dashboard/marks", label: t("dashboard.ctaEnterMarks"), icon: MarksIcon },
        { href: "/dashboard/progress", label: t("nav.progress"), icon: ProgressIcon },
        { href: "/dashboard/announcements#new-notice", label: t("dashboard.ctaPostNotice"), icon: AnnounceIcon },
      ]} />

      {!session.school.higherEd && <Suspense fallback={<PanelSkeleton height={190} />}><MyDayPanel /></Suspense>}
      {myClass && <Suspense fallback={<PanelSkeleton height={150} />}><ClassSummaryPanel sectionId={myClass.id} /></Suspense>}
      {myClass && !session.school.higherEd && <Suspense fallback={null}><CarePlansPanel /></Suspense>}

      {isScopedLead(session) && <DepartmentPanel session={session} />}
      {session.school.higherEd && <DutiesPanel />}

      {myClass && (
        <section className="mb-4 rounded-md border border-hair bg-surface p-4">
          <div className="text-[16px] font-semibold text-ink-900">{t("dashboard.myClass")}</div>
          <div className="mt-3 flex items-stretch gap-5">
            {/* Class name — left, large & regular, spanning the block height */}
            <div className="flex shrink-0 items-center">
              <span className="text-[36px] font-normal leading-none text-ink-900">{myClass.label}</span>
            </div>
            {/* 2×2 action grid */}
            <div className="grid flex-1 grid-cols-2 gap-2">
              {classActions.map((l) => {
                const Icon = l.icon;
                return (
                  <Link key={l.label} href={l.href} className="flex items-center gap-2 rounded-md border border-hair bg-surface px-3 py-3 text-[13px] font-medium text-ink-900 transition-colors hover:border-[#0F6CBD]/40">
                    <Icon size={18} className={NAV_COLOR[l.path] ?? "text-[#0F6CBD]"} />{l.label}
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {subjectSections.length > 0 && (
        <div className="mb-4 rounded-md border border-hair bg-surface p-4">
          <div className="mb-2.5 text-[13px] font-semibold text-ink-900">{session.school.higherEd ? "Sections you teach" : t("dashboard.otherSubjects")}</div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {subjectSections.map((m) => (
              <Link key={m.id} href={`/dashboard/progress?section=${m.id}&year=${yr}${m.subjects[0] ? `&subject=${m.subjects[0].id}` : ""}`}
                className="group rounded-md border border-hair bg-surface p-3.5 transition-colors hover:border-[#0F6CBD]/40 hover:bg-[#0F6CBD]/[0.05]">
                <div className="flex items-center justify-between">
                  <span className="text-[15px] font-semibold text-ink-900">{m.label}</span>
                  {!session.school.higherEd && <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-900">{t("dashboard.subjectOnly")}</span>}
                </div>
                <div className="mt-1 text-[13px] text-ink-900"><span className="text-ink-900">{t("dashboard.teaches")}: </span>{m.subjects.map((s) => s.name).join(", ") || "—"}</div>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="mb-4"><QuickLinks role={session.navRole as NavRole} /></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <AnnouncementsPanel />
        <EventsPanel />
      </div>
    </div>
  );
}
