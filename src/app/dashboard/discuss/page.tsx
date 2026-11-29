import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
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
  return (
    <div className="space-y-4">
      <PageHeader title="Course discussion" description="Ask doubts and discuss each course you take or teach this semester. Only the course's students and teachers can see its board." />
      <CourseBoard startThread={Number(one(sp.thread)) || null} />
    </div>
  );
}
