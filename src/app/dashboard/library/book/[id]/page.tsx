import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { getBook } from "@/lib/data/opac";
import { libraryChild } from "@/lib/library-child";
import { NoBook, OneBook } from "@/components/library/student-library";

type SP = Promise<Record<string, string | string[] | undefined>>;

// One title: where it is on the shelf, each copy and whether it is in, and the reservation (students, and parents for a child).
export default async function LibraryBookPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const denied = await guardTab("/dashboard/library/search");
  if (denied) return denied;
  const [session, sp, { id }] = await Promise.all([getSession(), searchParams, params]);
  if (!session) return null;
  const { child } = await libraryChild(session, sp);
  const n = Number(id);
  const student = session.role === "student" ? session.studentId : child;
  const book = Number.isInteger(n) && n > 0 ? await getBook(n, student) : null;
  const back = `/dashboard/library/search${child ? `?child=${child}` : ""}`;
  return book ? <OneBook book={book} back={back} parent={session.role === "guardian"} student={student} /> : <NoBook back={back} />;
}
