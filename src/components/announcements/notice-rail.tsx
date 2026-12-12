import Link from "@/components/ui/hover-link";
import type { Deadline } from "@/lib/notice-types";
import { LabelChip } from "./announcements-grid";

const kindWord: Record<Deadline["kind"], string> = { fee: "Fee", homework: "Homework", exam: "Exam form", window: "Window" };

// "3 Jan, in 5 days"
function when(due: string) {
  const d = new Date(`${due}T00:00:00+05:30`);
  const todayIst = new Date(`${new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00+05:30`);
  const days = Math.round((d.getTime() - todayIst.getTime()) / 86400000);
  const day = d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  return `${day}, ${days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}`;
}

// Right-hand rail for students and parents: dated things coming up, and the urgent notices.
export function NoticeRail({ deadlines, urgent }: { deadlines: Deadline[]; urgent: { id: number; title: string; time: string }[] }) {
  return (
    <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
      <section className="rounded-sm border border-hair bg-surface p-4" aria-label="Deadlines">
        <h2 className="text-[15px] font-bold text-ink-900">Deadlines</h2>
        {deadlines.length === 0 ? (
          <p className="mt-2 text-[13px] text-ink-700">Nothing is due in the next 30 days.</p>
        ) : (
          <ul className="mt-2 divide-y divide-hair">
            {deadlines.map((d, i) => (
              <li key={i} className="py-2">
                <Link href={d.link} className="block hover:underline">
                  <div className="text-[13px] font-semibold text-ink-900">{d.title}</div>
                  <div className="text-[12px] text-ink-700">{kindWord[d.kind]}{d.who ? `, ${d.who}` : ""} · {when(d.due)}</div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {urgent.length > 0 && (
        <section className="rounded-sm border border-hair bg-surface p-4" aria-label="Urgent notices">
          <h2 className="text-[15px] font-bold text-ink-900">Urgent <LabelChip label="urgent" /></h2>
          <ul className="mt-2 divide-y divide-hair">
            {urgent.map((u) => <li key={u.id} className="py-2 text-[13px]"><div className="font-semibold text-ink-900">{u.title}</div><div className="text-[12px] text-ink-700">{u.time}</div></li>)}
          </ul>
        </section>
      )}
    </aside>
  );
}
