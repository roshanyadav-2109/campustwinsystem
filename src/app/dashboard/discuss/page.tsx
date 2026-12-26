import { guardTab } from "@/lib/access";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { talkRedirect } from "@/lib/talk-host";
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
  // doubts live in TALK, in the course's own space (owner, 26 Dec 2026): links to this page open them there
  const host = (await headers()).get("host");
  if (talkRedirect(host, session.school.talkHost)) {
    const [semester, course] = (/^\d+-\d+$/.test(start) ? start : "").split("-").map((x) => Number(x) || null);
    const { data } = await (await createClient()).rpc("talk_doubt_place" as never, { p_thread: thread, p_semester: semester ?? null, p_course: course ?? null } as never);
    const place = data as { open: boolean; room: number | null } | null;
    if (place?.open) redirect(talkRedirect(host, session.school.talkHost, thread ? `/d/${thread}` : place.room ? `/s/${place.room}#doubts` : "/")!);
  }
  // no TALK here, or it is not open to this person: the board itself
  if (session.role === "student") return thread ? <StudentThread key={thread} id={thread} /> : <StudentBoards start={start} />;
  return thread ? <StaffThread key={thread} id={thread} /> : <StaffBoards key={start} start={start} />;
}
