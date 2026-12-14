"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { saveCourse, type CourseInput } from "@/app/dashboard/certification-courses/actions";
import { Msg, useRun } from "./shared";
import type { CcCourse, CcHome } from "./types";

type Opts = NonNullable<CcHome["create"]>;
const Req = () => <span data-req className="text-down" aria-hidden> *</span>;
const s = (v: number | null | undefined) => (v == null ? "" : String(Number(v)));

// Create or change a certification course (HoD, IQAC, office; the coordinator changes their own).
export function CourseForm({ course, opts, onSaved }: { course?: CcCourse; opts: Opts; onSaved?: (id: number | undefined) => void }) {
  const { pending, msg, run } = useRun();
  const [progs, setProgs] = useState<number[]>(course?.programme_ids ?? []);
  const [years, setYears] = useState<number[]>(course?.year_nos ?? []);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const submit = (f: FormData) => {
    const g = (k: string) => String(f.get(k) ?? "");
    const input: CourseInput = {
      title: g("title"), department_id: g("department") ? Number(g("department")) : null, coordinator_id: g("coordinator") ? Number(g("coordinator")) : null,
      description: g("description"), hours: g("hours"), mode: g("mode"), starts_on: g("starts_on"), ends_on: g("ends_on"), schedule_note: g("schedule_note"), apply_by: g("apply_by"),
      seats: g("seats"), programme_ids: progs, year_nos: years, fee: g("fee"), credits: g("credits"), approval: g("approval"),
      min_attendance: g("min_attendance"), pass_marks: g("pass_marks"), max_marks: g("max_marks"), cert_text: g("cert_text"),
    };
    run(() => saveCourse(course?.id ?? null, input), (r) => { if (r.ok) onSaved?.(r.id); });
  };
  return (
    <form action={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label={<>Course title<Req /></>} htmlFor="cc-title"><Input id="cc-title" name="title" required maxLength={160} defaultValue={course?.title ?? ""} /></Field></div>
        <Field label={<>Department{opts.any_department ? null : <Req />}</>} htmlFor="cc-dept">
          <Select id="cc-dept" name="department" required={!opts.any_department} defaultValue={course?.department_id ?? ""}>
            {opts.any_department && <option value="">Whole institution</option>}
            {opts.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="Coordinator" htmlFor="cc-coord">
          <Select id="cc-coord" name="coordinator" defaultValue={course?.coordinator_id ?? ""}><option value="">Not chosen yet</option>
            {opts.staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        </Field>
        <div className="sm:col-span-2"><Field label="What it covers" htmlFor="cc-desc"><Textarea id="cc-desc" name="description" maxLength={2000} defaultValue={course?.description ?? ""} /></Field></div>
        <Field label={<>Hours<Req /></>} htmlFor="cc-hours"><Input id="cc-hours" name="hours" required inputMode="decimal" defaultValue={s(course?.hours)} /></Field>
        <Field label={<>Mode<Req /></>} htmlFor="cc-mode">
          <Select id="cc-mode" name="mode" required defaultValue={course?.mode ?? "campus"}><option value="campus">On campus</option><option value="online">Online</option><option value="hybrid">Hybrid</option></Select>
        </Field>
        <Field label="Starts on" htmlFor="cc-from"><Input id="cc-from" name="starts_on" type="date" defaultValue={course?.starts_on ?? ""} /></Field>
        <Field label="Ends on" htmlFor="cc-to"><Input id="cc-to" name="ends_on" type="date" defaultValue={course?.ends_on ?? ""} /></Field>
        <Field label="Timings" htmlFor="cc-sched"><Input id="cc-sched" name="schedule_note" maxLength={300} placeholder="For example Saturdays 2 to 5 pm" defaultValue={course?.schedule_note ?? ""} /></Field>
        <Field label="Apply by" htmlFor="cc-apply"><Input id="cc-apply" name="apply_by" type="date" defaultValue={course?.apply_by ?? ""} /></Field>
        <Field label="Seats" htmlFor="cc-seats" hint="Leave empty for no limit. A waiting list starts when it is full."><Input id="cc-seats" name="seats" inputMode="numeric" defaultValue={s(course?.seats)} /></Field>
        <Field label="Accepting students" htmlFor="cc-appr">
          <Select id="cc-appr" name="approval" defaultValue={course?.approval ?? "coordinator"}><option value="coordinator">The coordinator approves each</option><option value="auto">Accepted at once</option></Select>
        </Field>
        <Field label="Fee in rupees" htmlFor="cc-fee" hint="Billed to the student when accepted. Leave empty for free."><Input id="cc-fee" name="fee" inputMode="decimal" defaultValue={s(course?.fee)} /></Field>
        <Field label="Credits" htmlFor="cc-cr" hint="Only if your institution counts them. They join the outside credits when the student passes."><Input id="cc-cr" name="credits" inputMode="decimal" defaultValue={s(course?.credits)} /></Field>
        <Field label="Attendance needed, %" htmlFor="cc-att"><Input id="cc-att" name="min_attendance" inputMode="decimal" defaultValue={s(course?.min_attendance)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Pass mark" htmlFor="cc-pass"><Input id="cc-pass" name="pass_marks" inputMode="decimal" defaultValue={s(course?.pass_marks)} /></Field>
          <Field label="Full marks" htmlFor="cc-max"><Input id="cc-max" name="max_marks" inputMode="decimal" defaultValue={s(course?.max_marks)} /></Field>
        </div>
        <div className="sm:col-span-2"><Field label="Words on the certificate" htmlFor="cc-text" hint="Starts after the student's name, for example: has successfully completed the add-on course"><Input id="cc-text" name="cert_text" maxLength={600} defaultValue={course?.cert_text ?? ""} /></Field></div>
      </div>
      <fieldset className="text-[13px]">
        <legend className="t-label mb-1">Who may join</legend>
        <p className="mb-1 text-[12px] text-muted">Tick none for everyone.</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {opts.programmes.map((p) => <label key={p.id} className="flex items-center gap-1.5"><input type="checkbox" checked={progs.includes(p.id)} onChange={() => setProgs(toggle(progs, p.id))} />{p.name}</label>)}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
          {[1, 2, 3, 4, 5].map((y) => <label key={y} className="flex items-center gap-1.5"><input type="checkbox" checked={years.includes(y)} onChange={() => setYears(toggle(years, y))} />Year {y}</label>)}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" type="submit" disabled={pending}>{pending ? "Saving" : course ? "Save" : "Create course"}</Button>
        <Msg msg={msg} />
      </div>
    </form>
  );
}
