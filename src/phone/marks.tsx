"use client";
// The teacher's exams on a phone: the subject as the title, its exam under it.
import Link from "@/components/ui/hover-link";
import { BlockInside } from "./block";
import { SubjectMark } from "./subject";

export type PhoneSheet = { id: number; subject: string; exam: string; cls: string; day: string; entered: number; size: number; state: "draft" | "submitted" | "returned" | "released"; word: string; href: string };
export function PhoneMarks({ rows }: { rows: PhoneSheet[] }) {
  // the exam is said once, over its own subjects
  const exams = [...new Set(rows.map((r) => r.exam))];
  return (
    <div className="space-y-6 lg:hidden">{exams.map((exam) => <section key={exam}><h2 className="t-h2">{exam}</h2><ul className="ph-list">{rows.filter((r) => r.exam === exam).map((r) => (
      <li key={r.id}><Link prefetch={false} href={r.href}>
        <BlockInside title={r.subject} pic={<SubjectMark name={r.subject} />} on={r.day} line={r.cls} act={r.state === "returned" ? "Correct" : r.state === "draft" && r.entered < r.size ? "Enter" : "Open"}
          chips={[...(r.state === "draft" ? [] : [{ text: r.word, tone: r.state === "released" ? "good" as const : r.state === "returned" ? "bad" as const : undefined }])]} />
      </Link></li>
    ))}</ul></section>)}</div>
  );
}
