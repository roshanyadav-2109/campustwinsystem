"use client";
// One thing in a list on a phone: its name, a line under it, facts as chips, and one button that says what to do.
import { btnClass } from "@/ui/parts";

export type PhoneBlock = { title: string; line?: string | null; chips: { text: string; tone?: "good" | "bad" }[]; act: string };
export function BlockInside({ title, line, chips, act }: PhoneBlock) {
  return (
    <>
      <span><b>{title}</b>{line && <small>{line}</small>}</span>
      <span className={btnClass(28, "secondary", "ph-btn")}>{act}</span>
      <span className="ph-chips">{chips.map((c) => <span key={c.text} data-tone={c.tone}>{c.text}</span>)}</span>
    </>
  );
}
