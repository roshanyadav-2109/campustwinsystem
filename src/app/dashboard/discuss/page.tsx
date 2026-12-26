import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { Empty } from "@/ui/parts";
import { StudentBoards, StudentThread } from "@/components/discuss/student-board";
import { StaffBoards, StaffThread } from "@/components/discuss/board";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Course discussion and doubts (colleges and universities): the page is a shell; the board loads from the browser.
export default async function DiscussPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/discuss");
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  if (!session.school.higherEd) return <Empty art="no-access" icon="team" title="For colleges and universities" />;
  const thread = Number(one(sp.thread)) || null, start = one(sp.board) ?? "";
  if (session.role === "student") return thread ? <StudentThread key={thread} id={thread} /> : <StudentBoards start={start} />;
  return thread ? <StaffThread key={thread} id={thread} /> : <StaffBoards key={start} start={start} />;
}
