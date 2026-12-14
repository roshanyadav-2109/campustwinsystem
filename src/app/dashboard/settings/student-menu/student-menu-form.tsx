"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { saveStudentMenu } from "./actions";

export function StudentMenuForm({ fees, leave, feesModule }: { fees: boolean; leave: boolean; feesModule: boolean }) {
  const [f, setF] = useState(fees);
  const [l, setL] = useState(leave);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await saveStudentMenu(f, l);
    setMsg(r.ok ? { ok: true, text: "Saved. Students see it on their next page." } : { ok: false, text: r.error });
  });
  return (
    <div className="max-w-xl rounded-md border border-hair bg-surface p-4">
      <fieldset className="space-y-3">
        <legend className="mb-1 text-[14px] font-semibold text-ink-900">Show these to students</legend>
        <label htmlFor="sm-fees" className="flex items-start gap-2.5 text-[14px] text-ink-900">
          <input id="sm-fees" type="checkbox" className="mt-1" checked={f} disabled={!feesModule} onChange={(e) => setF(e.target.checked)} />
          <span>Fees<span className="block text-[13px] text-ink-700">{feesModule ? "Students can see their fee dues and receipts. Parents always can." : "Fees is not switched on for this school."}</span></span>
        </label>
        <label htmlFor="sm-leave" className="flex items-start gap-2.5 text-[14px] text-ink-900">
          <input id="sm-leave" type="checkbox" className="mt-1" checked={l} onChange={(e) => setL(e.target.checked)} />
          <span>Leave<span className="block text-[13px] text-ink-700">Students can apply for leave themselves. Parents always can.</span></span>
        </label>
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button data-twin="student-menu-save" variant="primary" disabled={pending} onClick={save}>{pending ? "Saving…" : "Save"}</Button>
        {msg && <span role="status" className={msg.ok ? "text-[13px] text-up" : "text-[13px] font-medium text-down"}>{msg.text}</span>}
      </div>
    </div>
  );
}
