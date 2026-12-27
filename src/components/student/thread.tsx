// A conversation: who, when and what they wrote, one block for each message. Server and client safe.
import { Face } from "@/ui/parts";
import { StaffFace, StudentFace } from "@/ui/student-name";

export type Post = { id: string | number; name: string; at: string; /** plain text, or a piece of its own (links, an edit form) */ body: React.ReactNode; photo?: string | null; /** whose photo, when the list knows the person */ staffId?: number | null; studentId?: number | null; reply?: boolean; /** beside the name: the accepted answer */ mark?: React.ReactNode; /** under the words: reply, remove, files */ after?: React.ReactNode };

export function Thread({ posts }: { posts: Post[] }) {
  return (
    <ul className="space-y-3">
      {posts.map((p) => (
        <li key={p.id} className={`grid grid-cols-[32px_minmax(0,1fr)] gap-3 ${p.reply ? "ml-6 lg:ml-11" : ""}`}>
          {p.staffId ? <StaffFace id={p.staffId} name={p.name} size={32} /> : p.studentId ? <StudentFace id={p.studentId} name={p.name} size={32} /> : <Face name={p.name} photo={p.photo} size={32} />}
          <article className="rounded-[8px] bg-panel px-4 py-3 text-[14px] text-ink-900">
            <header className="mb-1 flex flex-wrap items-baseline gap-x-3"><b className="font-semibold">{p.name}</b>{p.mark}<time className="ml-auto text-[12px]">{p.at}</time></header>
            {typeof p.body === "string" ? <p className="whitespace-pre-wrap leading-[21px]">{p.body}</p> : p.body}
            {p.after}
          </article>
        </li>
      ))}
    </ul>
  );
}
