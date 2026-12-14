"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import { createExamCellLogin } from "@/app/dashboard/settings/positions/actions";

export type ExamCellInfo = {
  higher_ed: boolean; can_create: boolean; domains: string[];
  accounts: { staff_id: number; name: string; email: string | null; signed_in: boolean }[];
};

// Colleges and universities (1004): the exam cell is its own office with its own institutional login (examcell@...), like the
// office's. Exam-cell work (papers, hall tickets, seating, scripts, results) is done there; the head and the office see results.
export function ExamCellLogin({ info }: { info: ExamCellInfo }) {
  const [email, setEmail] = useState(info.domains[0] ? `examcell@${info.domains[0]}` : "");
  const [name, setName] = useState("Exam Cell");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!info.higher_ed) return null;
  return (
    <Card>
      <CardHeader title="Exam cell login" />
      <CardBody className="space-y-3 text-[13px]">
        <p className="text-ink-700">The exam cell is its own office: papers, hall tickets, seating, scripts, marks and results are done from its login.
          The head and the office see published results.</p>
        {info.accounts.length > 0 && (
          <ul className="space-y-1">{info.accounts.map((a) => (
            <li key={a.staff_id}><span className="font-medium">{a.name}</span> <span className="text-ink-700">{a.email}</span>{" "}
              <span className={a.signed_in ? "text-up" : "text-ink-500"}>{a.signed_in ? "signed in before" : "not signed in yet"}</span></li>))}
          </ul>
        )}
        {info.can_create && info.domains.length === 0 && (
          <p className="text-ink-700">Add the institution&apos;s official email domains first (<a className="text-[#2a5ee0] hover:underline" href="/dashboard/settings/official-email">Official email domains</a>): the exam cell&apos;s login must be on one of them.</p>
        )}
        {info.can_create && info.domains.length > 0 && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await createExamCellLogin(email, name);
              setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
              if (r.ok) router.refresh();
            });
          }}>
            <div className="w-72"><Label htmlFor="ec-email">Email</Label>
              <Input id="ec-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`examcell@${info.domains[0]}`} /></div>
            <div className="w-48"><Label htmlFor="ec-name">Name shown</Label>
              <Input id="ec-name" required value={name} onChange={(e) => setName(e.target.value)} /></div>
            <Button size="sm" type="submit" disabled={pending || !email.trim()}>{info.accounts.length ? "Add another login" : "Create the exam cell login"}</Button>
          </form>
        )}
        {msg && <p role={msg.ok ? "status" : "alert"} className={`font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
      </CardBody>
    </Card>
  );
}
