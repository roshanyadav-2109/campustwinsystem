import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { StudentBoards, StudentThread } from "@/components/discuss/student-board";
import { CourseBoard } from "@/components/discuss/board";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Course discussion and doubts (colleges and universities): the page is a shell; the board loads from the browser.
export default async function DiscussPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/discuss");
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  if (!session.school.higherEd) return <EmptyState art="nothing-yet" title="For colleges and universities" />;
  if (session.role === "student") {
    const thread = Number(one(sp.thread)) || null;
    return thread ? <StudentThread key={thread} id={thread} /> : <StudentBoards start={one(sp.board) ?? ""} />;
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Course discussion" description="Doubts and talk for each of your courses. Only its students and teachers see a board." />
      <CourseBoard startThread={Number(one(sp.thread)) || null} />
    </div>
  );
}
