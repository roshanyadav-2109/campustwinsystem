"use client";
// Office: create the next academic session, then promote students into it.
import { useState } from "react";
import { createAcademicYear } from "@/app/dashboard/promotion/actions";
import { useAct } from "@/components/student/records";
import { Btn, Fld, Input, Note } from "@/ui/parts";

export function NewSessionForm({ name, start, end }: { name: string; start: string; end: string }) {
  const [f, setF] = useState({ name, start, end });
  const { pending, run, problem } = useAct();
  return (
    <form noValidate className="max-w-[560px] space-y-5 rounded-[8px] bg-panel p-6" onSubmit={(e) => { e.preventDefault(); run(() => createAcademicYear({ name: f.name.trim(), startDate: f.start, endDate: f.end })); }}>
      <div><h2 className="ct-h2">Create the next year</h2><p className="mt-1">Students are promoted into it. It does not become the current year yet.</p></div>
      <Fld label="Name" htmlFor="ny-n"><Input required id="ny-n" placeholder="2026-27" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Fld>
      <div className="grid grid-cols-2 gap-4"><Fld label="From" htmlFor="ny-f"><Input required id="ny-f" type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Fld><Fld label="To" htmlFor="ny-t"><Input required id="ny-t" type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Fld></div>
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn type="submit" kind="primary" disabled={pending || !f.name.trim() || !f.start || !f.end}>{pending ? "Saving" : "Create the year"}</Btn>
    </form>
  );
}
