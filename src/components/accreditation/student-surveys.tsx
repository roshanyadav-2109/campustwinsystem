"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { openSurvey, submitSurvey, type StudentSurvey } from "@/app/dashboard/outcomes/surveys/actions";
import { RatingForm } from "@/components/accreditation/rating-form";

export type MySurvey = { id: number; kind: string; title: string; target: string; closes_at: string | null; questions: number; done: boolean };

export function StudentSurveys({ surveys }: { surveys: MySurvey[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<StudentSurvey | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!surveys.length && !open) return <p className="text-[13px] text-ink-500">No surveys for you right now. When a course or your programme asks for one, it shows here and in your notifications.</p>;
  return (
    <div className="space-y-4">
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
      {!open && <Card>
        <CardHeader title="Surveys for you" />
        <CardBody className="text-[13px]">
          <ul className="divide-y divide-hair">{surveys.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div><p className="font-medium">{s.title}</p><p className="text-ink-500">{s.target} · {s.questions} questions{s.closes_at ? ` · closes ${new Date(s.closes_at).toLocaleDateString("en-IN")}` : ""}</p></div>
            {s.done ? <span className="text-ink-500">Answered, thank you</span> :
              <Button size="sm" disabled={pending} onClick={() => start(async () => { setMsg(null); const r = await openSurvey(s.id); if (r.ok) setOpen(r.data); else setMsg({ ok: false, text: r.error }); })}>Answer</Button>}
          </li>)}</ul>
        </CardBody>
      </Card>}
      {open && <Card>
        <CardHeader title={open.title} action={<Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Back</Button>} />
        <CardBody className="text-[13px]">
          <RatingForm items={open.items} scaleMax={open.scale_max} pending={pending} intro="For each outcome: how well can you now do this? 1 is not at all, the top of the scale is fully. Skip any you can't judge."
            onSubmit={(ratings) => start(async () => {
              const r = await submitSurvey(open.id, ratings);
              if (r.ok) { setOpen(null); setMsg({ ok: true, text: "Thank you. Your answers are in." }); router.refresh(); } else setMsg({ ok: false, text: r.error });
            })} />
        </CardBody>
      </Card>}
    </div>
  );
}
