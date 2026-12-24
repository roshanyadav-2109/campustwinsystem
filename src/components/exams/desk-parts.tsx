"use client";
// Small pieces the exam cell's pages share: the exam filter, the heading of a table, and one way to run an action and say how it went.
import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useNavigate } from "@/components/nav-progress";
import { Filter, Note } from "@/ui/parts";

/** Which exam the page is about. The newest is chosen; another one is a step away in the same place on every page. */
export function ExamFilter({ sessions, sessionId, label = "Exam", param = "session" }: { sessions: { id: number; name: string }[]; sessionId: number; label?: string; param?: string }) {
  const navigate = useNavigate();
  const path = usePathname();
  if (!sessions.length) return null;
  return <Filter label={label} value={String(sessionId)} changed={sessionId !== sessions[0].id} onChange={(v) => navigate(`${path}?${param}=${v}`)} options={sessions.map((s) => ({ value: String(s.id), label: s.name }))} />;
}

export function TableHead({ id, title, children }: { id?: string; title: string; children?: React.ReactNode }) {
  return (
    <div id={id} className="mb-3 mt-9 flex min-h-[34px] scroll-mt-24 flex-wrap items-center gap-2">
      <h2 className="mr-auto text-[15.5px] font-semibold leading-[22px]">{title}</h2>
      {children}
    </div>
  );
}

export type Answer = { ok: true; message?: string } | { ok: false; error: string };
/** Runs a server action, keeps its answer and refreshes the page after a success. */
export function useAct() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<Answer>, after?: () => void) => {
    setMsg(null);
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.message ?? "Saved" } : { ok: false, text: r.error });
      if (r.ok) { after?.(); router.refresh(); }
    });
  };
  return { msg, setMsg, pending, run, note: msg && <Note ok={msg.ok}>{msg.text}</Note> };
}
