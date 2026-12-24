"use client";
import { useState } from "react";
import { saveCourse, type CourseInput } from "@/app/dashboard/certification-courses/actions";
import { PickOne } from "@/components/lead/pick";
import { Btn, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { Choices } from "@/ui/kit";
import { useRun } from "./shared";
import type { CcCourse, CcHome } from "./types";

type Opts = NonNullable<CcHome["create"]>;
const s = (v: number | null | undefined) => (v == null ? "" : String(Number(v)));

// Create or change a certification course (HoD, IQAC, office; the coordinator changes their own).
export function CourseForm({ course, opts, onSaved }: { course?: CcCourse; opts: Opts; onSaved?: (id: number | undefined) => void }) {
  const { pending, msg, run } = useRun();
  const [progs, setProgs] = useState<string[]>((course?.programme_ids ?? []).map(String));
  const [years, setYears] = useState<string[]>((course?.year_nos ?? []).map(String));
  const [coord, setCoord] = useState(s(course?.coordinator_id)), [mode, setMode] = useState<string>(course?.mode ?? "campus"), [approval, setApproval] = useState<string>(course?.approval ?? "coordinator");
  const submit = (f: FormData) => {
    const g = (k: string) => String(f.get(k) ?? "");
    const input: CourseInput = {
      title: g("title"), department_id: g("department") ? Number(g("department")) : null, coordinator_id: coord ? Number(coord) : null,
      description: g("description"), hours: g("hours"), mode, starts_on: g("starts_on"), ends_on: g("ends_on"), schedule_note: g("schedule_note"), apply_by: g("apply_by"),
      seats: g("seats"), programme_ids: progs.map(Number), year_nos: years.map(Number), fee: g("fee"), credits: g("credits"), approval,
      min_attendance: g("min_attendance"), pass_marks: g("pass_marks"), max_marks: g("max_marks"), cert_text: g("cert_text"),
    };
    run(() => saveCourse(course?.id ?? null, input), (r) => { if (r.ok) onSaved?.(r.id); });
  };
  const two = "grid grid-cols-2 gap-4", head = "text-[16px] font-semibold";
  return (
    <form className="space-y-8" onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }}>
      <section className="space-y-5">
        <Fld label="Course title" htmlFor="cc-title"><Input id="cc-title" name="title" required maxLength={160} defaultValue={course?.title ?? ""} /></Fld>
        <Fld label="Department" htmlFor="cc-dept"><Select id="cc-dept" name="department" required={!opts.any_department} defaultValue={course?.department_id ?? ""}>{opts.any_department && <option value="">Whole institution</option>}{opts.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Fld>
        <PickOne label="Coordinator" placeholder="Name" options={opts.staff.map((x) => ({ value: String(x.id), label: x.name }))} value={coord} onChange={setCoord} />
        <Fld label="What it covers" htmlFor="cc-desc"><Textarea id="cc-desc" name="description" rows={3} maxLength={2000} defaultValue={course?.description ?? ""} /></Fld>
      </section>
      <section className="space-y-5">
        <h3 className={head}>When and where</h3>
        <Choices label="Where" value={mode} onChange={([v]) => setMode(v)} options={[{ value: "campus", label: "On campus" }, { value: "online", label: "Online" }, { value: "hybrid", label: "Hybrid" }]} />
        <div className={two}>
          <Fld label="Hours" htmlFor="cc-hours"><Input id="cc-hours" name="hours" required inputMode="decimal" defaultValue={s(course?.hours)} /></Fld>
          <Fld label="Apply by" htmlFor="cc-apply"><Input id="cc-apply" name="apply_by" type="date" defaultValue={course?.apply_by ?? ""} /></Fld>
          <Fld label="Starts on" htmlFor="cc-from"><Input id="cc-from" name="starts_on" type="date" defaultValue={course?.starts_on ?? ""} /></Fld>
          <Fld label="Ends on" htmlFor="cc-to"><Input id="cc-to" name="ends_on" type="date" defaultValue={course?.ends_on ?? ""} /></Fld>
        </div>
        <Fld label="Timings" htmlFor="cc-sched"><Input id="cc-sched" name="schedule_note" maxLength={300} placeholder="Saturdays 2 to 5 pm" defaultValue={course?.schedule_note ?? ""} /></Fld>
      </section>
      <section className="space-y-5">
        <h3 className={head}>Who may join</h3>
        {opts.programmes.length > 0 && <Fld label="Programmes" hint="None chosen: everyone"><Choices many label="Programmes" value={progs} onChange={setProgs} options={opts.programmes.map((p) => ({ value: String(p.id), label: p.name }))} /></Fld>}
        <Fld label="Years" hint="None chosen: every year"><Choices many label="Years" value={years} onChange={setYears} options={[1, 2, 3, 4, 5].map((y) => ({ value: String(y), label: `Year ${y}` }))} /></Fld>
        <Fld label="Accepting students"><Choices label="Accepting students" value={approval} onChange={([v]) => setApproval(v)} options={[{ value: "coordinator", label: "The coordinator approves each" }, { value: "auto", label: "Accepted at once" }]} /></Fld>
        <div className={two}>
          <Fld label="Seats" hint="Empty: no limit. When full, others wait" htmlFor="cc-seats"><Input id="cc-seats" name="seats" inputMode="numeric" defaultValue={s(course?.seats)} /></Fld>
          <Fld label="Fee in rupees" hint="Billed when accepted. Empty: free" htmlFor="cc-fee"><Input id="cc-fee" name="fee" inputMode="decimal" defaultValue={s(course?.fee)} /></Fld>
        </div>
      </section>
      <section className="space-y-5">
        <h3 className={head}>Passing and the certificate</h3>
        <div className={two}>
          <Fld label="Attendance needed, %" htmlFor="cc-att"><Input id="cc-att" name="min_attendance" inputMode="decimal" defaultValue={s(course?.min_attendance)} /></Fld>
          <Fld label="Credits" hint="Join the outside credits on passing" htmlFor="cc-cr"><Input id="cc-cr" name="credits" inputMode="decimal" defaultValue={s(course?.credits)} /></Fld>
          <Fld label="Pass mark" htmlFor="cc-pass"><Input id="cc-pass" name="pass_marks" inputMode="decimal" defaultValue={s(course?.pass_marks)} /></Fld>
          <Fld label="Full marks" htmlFor="cc-max"><Input id="cc-max" name="max_marks" inputMode="decimal" defaultValue={s(course?.max_marks)} /></Fld>
        </div>
        <Fld label="Words on the certificate" htmlFor="cc-text" hint="Follow the student's name, such as: has successfully completed the add-on course"><Textarea id="cc-text" name="cert_text" rows={2} maxLength={600} defaultValue={course?.cert_text ?? ""} /></Fld>
      </section>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      <Btn kind="primary" type="submit" disabled={pending}>{pending ? "Saving" : course ? "Save" : "Create the course"}</Btn>
    </form>
  );
}
