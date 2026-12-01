"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { createOnlineExam } from "@/app/dashboard/tests/proctor-actions";

/** Make the online exam of an exam-timetable paper, then open it to add the questions. */
export function OnlineExamButton({ paperId }: { paperId: number }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  return (<span className="inline-flex items-center gap-2">
    <Button size="sm" variant="subtle" disabled={pending} onClick={() => start(async () => { const r = await createOnlineExam(paperId); if (r.ok) router.push(`/dashboard/tests?edit=${r.data}`); else setErr(r.error); })}>Take it online</Button>
    {err && <span role="alert" className="text-[12px] text-down">{err}</span>}</span>);
}
