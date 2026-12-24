import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { getBook, OPAC_TYPE } from "@/lib/data/opac";
import { libraryChild } from "@/lib/library-child";
import { fmtDay } from "@/components/library/shared";
import { Card, Chip, Empty, Kv, PageHead } from "@/ui/parts";
import { NoBook, OneBook } from "@/components/library/student-library";
import { Availability, LibTabs, where } from "@/components/library/opac";
import { CancelReservation, ReserveButton } from "@/components/library/reserve";

type SP = Promise<Record<string, string | string[] | undefined>>;
const COPY_STATUS: Record<string, string> = { available: "In the library", issued: "On loan", repair: "Being repaired" };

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
  if (session.role === "student" || session.role === "guardian") return book ? <OneBook book={book} back={back} parent={session.role === "guardian"} student={student} /> : <NoBook back={back} />;
  if (!book) {
    return (
      <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
        <PageHead title="Library" back={{ href: back, label: "Search the catalogue" }} />
        <Card><Empty icon="library" title="That title is not in the catalogue" /></Card>
      </div>
    );
  }
  const canReserve = !!student && book.available <= 0 && !book.with_me && !book.mine;
  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <PageHead title={book.title} sub={book.author} back={{ href: back, label: "Search the catalogue" }} />
      <LibTabs active="search" child={child} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Details">
          <div className="flex flex-col gap-1.5">
            <Kv k="Type" v={OPAC_TYPE[book.type] ?? book.type} />
            <Kv k="Author" v={book.author} />
            <Kv k="Publisher" v={book.publisher} />
            <Kv k="Year" v={book.year} />
            <Kv k="Subject" v={book.subject || book.category} />
            <Kv k="Language" v={book.language} />
            <Kv k="ISBN" v={book.isbn} />
          </div>
          {book.summary && <p className="mt-3 text-[14px] text-[var(--ct-text)]">{book.summary}</p>}
        </Card>
        <Card title="Where to find it" right={<Availability copies={book.copies} available={book.available} />}>
          <div className="flex flex-col gap-1.5">
            <Kv k="Library" v={book.branch} />
            <Kv k="Shelf" v={book.shelf} />
            <Kv k="Rack" v={book.rack} />
            {!where(book) && <p className="ct-meta">Ask at the library desk.</p>}
          </div>
          {book.copy_list.length > 0 ? (
            <table className="ct-table mt-3">
              <thead><tr><th>Copy</th><th>Status</th><th>Expected back</th></tr></thead>
              <tbody>{book.copy_list.map((c) => (
                <tr key={c.no}><td>{c.no}</td><td>{COPY_STATUS[c.status] ?? c.status}</td><td>{c.status === "issued" ? fmtDay(c.due_on) : ""}</td></tr>
              ))}</tbody>
            </table>
          ) : book.available <= 0 && book.expected_back ? (
            <p className="mt-3 text-[14px]">All copies are out. The first is due back on {fmtDay(book.expected_back)}.</p>
          ) : null}
          {book.waiting > 0 && <p className="ct-meta mt-2">{book.waiting} {book.waiting === 1 ? "person is" : "people are"} waiting for it.</p>}
        </Card>
      </div>
      <Card title="Reserve">
        {book.with_me ? (
          <p className="text-[14px]">{session.role === "guardian" ? "This book is already issued to your child." : "This book is already issued to you."}</p>
        ) : book.mine ? (
          <div className="flex flex-col gap-2">
            {book.mine.status === "ready"
              ? <p className="text-[14px]"><Chip tone="ok">Ready</Chip> A copy is kept for {session.role === "guardian" ? "your child" : "you"} at the library for 3 days.</p>
              : <p className="text-[14px]">Reserved. {session.role === "guardian" ? "Your child is" : "You are"} number {book.mine.position} in the queue, and {session.role === "guardian" ? "the family" : "you"} will be told when a copy is back.</p>}
            <CancelReservation holdId={book.mine.id} />
          </div>
        ) : canReserve ? (
          <div className="flex flex-col gap-2">
            <p className="text-[14px]">All copies are out. Reserve it and {session.role === "guardian" ? "the family" : "you"} will be told when one is back.</p>
            <ReserveButton bookId={book.id} studentId={session.role === "guardian" ? child : null} />
          </div>
        ) : student ? (
          <p className="text-[14px]">A copy is on the shelf. Collect it at the library desk.</p>
        ) : (
          <p className="text-[14px]">Reservations are for students and parents. Staff can borrow from the library desk.</p>
        )}
      </Card>
    </div>
  );
}
