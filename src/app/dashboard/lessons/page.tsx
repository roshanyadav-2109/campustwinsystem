import { redirect } from "next/navigation";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { LessonsView } from "@/components/lessons/lessons-view";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Lessons: for each subject, what every lecture covered, the material shared, and how far the syllabus has got.
// A college or university student finds this as the "Topics and materials" tab of "Attendance and topics".
export default async function LessonsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/lessons");
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  if (session.role === "student" && session.school.higherEd) {
    const p = one(sp.p);
    redirect(`/dashboard/lectures?tab=topics${p ? `&p=${encodeURIComponent(p)}` : ""}`);
  }
  return <LessonsView sp={sp} />;
}
