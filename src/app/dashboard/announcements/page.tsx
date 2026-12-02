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

const posterKey: Record<string, string> = { principal: "announce.byPrincipal", office: "announce.byOffice", class_teacher: "announce.byClassTeacher", subject_teacher: "announce.byTeacher" };

export default async function AnnouncementsPage() {
  const denied = await guardTab("/dashboard/announcements");
  if (denied) return denied;
  const session = (await getSession())!;
  const { t, locale } = await getDashT();

  const items = await getAnnouncements();
  const isStaff = !!session.staffId;
  const [scope, labels] = await Promise.all([
    isStaff ? getStaffScope() : Promise.resolve(null),
    getSectionLabels(items.flatMap((a) => a.section_ids ?? (a.section_id ? [a.section_id] : []))),
  ]);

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

  const gridItems = items.map((a) => {
    const role = a.staff?.role ?? "subject_teacher";
    return {
      id: a.id,
      poster: t(posterKey[role] ?? "announce.byOffice"),
      time: fmtRelative(locale, a.published_at),
      title: a.title,
      body: a.body,
      scope: audience(a),
      imageUrl: a.image_url,
    };
  });
  const feed = gridItems.length ? (
    <AnnouncementsGrid items={gridItems} />
  ) : (
    <EmptyState title={t("common.noData")} hint={isStaff ? t("announce.new") : undefined} />
  );

  if (!isStaff || !scope) return feed;
  // colleges and universities: a teacher can announce to one course's registered students
  let courses: AnnounceCourse[] = [];
  let parents = false;
  if (session.school.higherEd) {
    const supabase = await createClient();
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
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      {feed}
      {/* phones: posting comes first (folded to one button), then the notices; side by side on a wide screen */}
      <div className="order-first space-y-5 lg:order-none">
        {(!session.school.higherEd || session.isAdminScope || batchSections.length > 0) && (
          <AnnouncementForm sections={batchSections} allowSchool={session.school.higherEd ? !!session.isAdminScope : scope.isAdmin}
            sectionsLabel={session.school.higherEd ? (session.isAdminScope ? "Choose batches" : "My batch") : undefined} />
        )}
        {courses.length > 0 && <CourseAnnouncement courses={courses} isAdmin={!!session.isAdminScope} parents={parents} />}
      </div>
    </div>
  );
}
