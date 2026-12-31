"use client";
// One thing in a list on a phone: its name, a line under it, facts as chips, and one button that says what to do.
import { btnClass } from "@/ui/parts";

export type PhoneBlock = { title: string; /** the face beside a name */ pic?: React.ReactNode; line?: React.ReactNode; chips: ({ text: string; tone?: "good" | "bad" } | null | false | "" | undefined)[]; act?: string };
export function BlockInside({ title, pic, line, chips, act }: PhoneBlock) {
  const facts = chips.filter((c): c is { text: string; tone?: "good" | "bad" } => !!c && !!c.text);
  return (
    <>
      <span className={pic ? "ph-who" : undefined}>{pic}<span><b>{title}</b>{line && <small>{line}</small>}</span></span>
      {act && <span className={btnClass(28, "secondary", "ph-btn")}>{act}</span>}
      {facts.length > 0 && <span className="ph-chips">{facts.map((c) => <span key={c.text} data-tone={c.tone}>{c.text}</span>)}</span>}
    </>
  );
}
