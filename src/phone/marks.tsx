"use client";
// The teacher's exams on a phone: the subject as the title, its exam under it.
import Link from "@/components/ui/hover-link";
import { BlockInside } from "./block";

export type PhoneSheet = { id: number; subject: string; exam: string; cls: string; day: string; entered: number; size: number; state: "draft" | "submitted" | "returned" | "released"; word: string; href: string };
export function PhoneMarks({ rows }: { rows: PhoneSheet[] }) {
  return (
    <ul className="ph-list lg:hidden">{rows.map((r) => (
      <li key={r.id}><Link prefetch={false} href={r.href}>
        <BlockInside title={r.subject} line={r.exam} act={r.state === "returned" ? "Correct" : r.state === "draft" && r.entered < r.size ? "Enter" : "Open"}
          chips={[{ text: r.cls }, { text: r.day }, { text: `${r.entered}/${r.size} entered` }, ...(r.state === "draft" ? [] : [{ text: r.word, tone: r.state === "released" ? "good" as const : r.state === "returned" ? "bad" as const : undefined }])]} />
      </Link></li>
    ))}</ul>
  );
}
