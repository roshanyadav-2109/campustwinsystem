import { getSession } from "@/lib/session";
import { getAnnouncements, getSectionLabels } from "@/lib/data/announcements";
import { getDashT } from "@/i18n/server";
import { fmtRelative } from "@/i18n/format";
import { EmptyState } from "@/components/ui/empty";
import { AnnouncementForm } from "@/components/announcements/announcement-form";
import { AnnouncementsGrid } from "@/components/announcements/announcements-grid";
import { getStaffScope } from "@/lib/data/scope";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { CourseAnnouncement, type AnnounceCourse } from "@/components/announcements/course-announcement";
import { StudentNotices } from "@/components/announcements/student-notices";
import { TeacherNotices } from "@/components/announcements/teacher-notices";
import type { Deadline, NoticeExtra } from "@/lib/notice-types";

const posterKey: Record<string, string> = { principal: "announce.byPrincipal", office: "announce.byOffice", class_teacher: "announce.byClassTeacher", subject_teacher: "announce.byTeacher" };

const istDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
const istDate = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const istTime = (d: string) => new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function AnnouncementsPage() {
  const denied = await guardTab("/dashboard/announcements");
  if (denied) return denied;
  const session = (await getSession())!;
  const { t, locale } = await getDashT();

  const items = await getAnnouncements();
  const isStaff = !!session.staffId;
  const supabase0 = await createClient();
  const [scope, labels, extraRes, dlRes] = await Promise.all([
    isStaff ? getStaffScope() : Promise.resolve(null),
    getSectionLabels(items.flatMap((a) => a.section_ids ?? (a.section_id ? [a.section_id] : []))),
    // labels, reactions, comments, polls and read marks for these notices, in one call (migration 0994)
    items.length ? supabase0.rpc("announcement_extras" as never, { p_ids: items.slice(0, 100).map((a) => a.id) } as never) : Promise.resolve({ data: null }),
    // dated things coming up, for a student or a parent
    !isStaff ? supabase0.rpc("my_deadlines" as never) : Promise.resolve({ data: null }),
  ]);
  const extras = ((extraRes.data ?? {}) as unknown as Record<string, NoticeExtra>);
  const deadlines = ((dlRes.data ?? []) as unknown as Deadline[]);

  // Who an announcement is for, in words: "Whole school", "VIII-A",
  // or "VIII-A, VIII-B, IX-A +3 more".
  const audience = (a: (typeof items)[number]) => {
    if (a.course) return `${a.course.code} ${a.course.name}`;
    if (a.scope === "school") return t("announce.scopeSchool");
    if (a.scope === "class") return t("announce.scopeClass");
    const ids = a.section_ids ?? (a.section_id ? [a.section_id] : []);
    const names = ids.map((id) => labels.get(id)).filter(Boolean) as string[];
    if (!names.length) return t("announce.scopeSection");
    return names.length > 4 ? `${names.slice(0, 4).join(", ")} ${t("announce.sectionsMore", { n: names.length - 4 })}` : names.join(", ");
  };

  // urgent notices stay on top; otherwise newest first
  const ordered = [...items].sort((a, b) => Number(extras[b.id]?.label === "urgent") - Number(extras[a.id]?.label === "urgent"));
  if (!isStaff || !scope) {
    // students and parents: what is new, urgent and due, then one table
    const today = istDay(new Date());
    return (
      <StudentNotices title={t("announce.title")}
        items={ordered.map((a) => ({ id: a.id, from: t(posterKey[a.staff?.role ?? "subject_teacher"] ?? "announce.byOffice"), date: istDate(a.published_at), time: istTime(a.published_at),
          title: a.title, body: a.body, audience: audience(a), imageUrl: a.image_url, extra: extras[a.id] ?? null }))}
        deadlines={deadlines.map((d) => {
          const days = Math.round((Date.parse(`${d.due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
          return { ...d, day: new Date(`${d.due}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }), left: days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days` };
        })} />
    );
  }
  const gridItems = ordered.map((a) => {
    const role = a.staff?.role ?? "subject_teacher";
    return {
      id: a.id,
      poster: t(posterKey[role] ?? "announce.byOffice"),
      time: fmtRelative(locale, a.published_at),
      title: a.title,
      body: a.body,
      scope: audience(a),
      imageUrl: a.image_url,
      extra: extras[a.id] ?? null,
    };
  });
  const feed = gridItems.length ? (
    <AnnouncementsGrid items={gridItems} />
  ) : (
    <EmptyState title={t("common.noData")} hint={t("announce.new")} />
  );

  // colleges and universities: a teacher can announce to one course's registered students
  let courses: AnnounceCourse[] = [];
  let parents = false;
  if (session.school.higherEd) {
    const supabase = supabase0;
    const [{ data: cs }, { data: sc }] = await Promise.all([
      supabase.rpc("my_announce_courses" as never),
      session.isAdminScope ? supabase.from("school").select("course_announce_parents" as "id").eq("id", session.schoolId).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    courses = (cs ?? []) as unknown as AnnounceCourse[];
    parents = !!(sc as unknown as { course_announce_parents?: boolean } | null)?.course_announce_parents;
  }

  // colleges and universities: a batch in-charge posts to the batches they are in charge of (the database enforces it); the office to any
  const batchSections = session.school.higherEd && !session.isAdminScope
    ? scope.sectionMeta.filter((m) => m.isClassTeacher).map((m) => ({ id: m.id, name: m.sectionName, class_id: m.classId, class_name: m.className, class_level: m.classLevel }))
    : scope.sections;
  if (!session.isAdminScope && !scope.isAdmin) {
    // teachers: one table, posting at the side; the head and the office keep the board below
    return (
      <TeacherNotices title={t("announce.title")} colleges={session.school.higherEd} sections={batchSections} courses={courses} parents={parents}
        items={ordered.map((a) => ({ id: a.id, from: t(posterKey[a.staff?.role ?? "subject_teacher"] ?? "announce.byOffice"), date: istDate(a.published_at), time: istTime(a.published_at),
          title: a.title, body: a.body, audience: audience(a), imageUrl: a.image_url, extra: extras[a.id] ?? null }))} />
    );
  }
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      {feed}
      {/* phones: posting comes first (folded to one button), then the notices; side by side on a wide screen */}
      <div className="order-first space-y-5 lg:order-none">
        {(!session.school.higherEd || session.isAdminScope || batchSections.length > 0) && (
          <AnnouncementForm colleges={session.school.higherEd} sections={batchSections} allowSchool={session.school.higherEd ? !!session.isAdminScope : scope.isAdmin}
            sectionsLabel={session.school.higherEd ? (session.isAdminScope ? "Choose batches" : "My batch") : undefined} />
        )}
        {courses.length > 0 && <CourseAnnouncement colleges courses={courses} isAdmin={!!session.isAdminScope} parents={parents} />}
      </div>
    </div>
  );
}
