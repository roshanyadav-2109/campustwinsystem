"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn } from "@/ui/parts";
import { createOnlineExam } from "@/app/dashboard/tests/proctor-actions";

/** Make the online exam of an exam-timetable paper, then open it to add the questions. */
export function OnlineExamButton({ paperId }: { paperId: number }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  return (<span className="inline-flex items-center gap-2">
    <Btn size={28} disabled={pending} onClick={() => start(async () => { const r = await createOnlineExam(paperId); if (r.ok) router.push(`/dashboard/tests?edit=${r.data}`); else setErr(r.error); })}>Take it online</Btn>
    {err && <span role="alert" className="whitespace-normal">{err}</span>}</span>);
}
