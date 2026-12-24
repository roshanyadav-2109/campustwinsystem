"use client";
import { useState } from "react";
import { emptyChoices, type NoticeChoices } from "@/lib/notice-types";
import { postCourseAnnouncement, setCourseAnnounceParents } from "@/app/dashboard/announcements/course-actions";
import { PickOne } from "@/components/lead/pick";
import { useAct } from "@/components/student/records";
import { Btn, Fld, Input, Note, Textarea } from "@/ui/parts";
import { Checkbox, Choices } from "@/ui/kit";
import { NoticeOptions } from "./notice-options";

export type AnnounceCourse = { course_id: number; semester_id: number; code: string; name: string; students: number; sections?: { id: number; label: string }[] };

// Announce to one course: its registered students (repeaters included), its teachers, and parents when the institution says so.
export function CourseAnnouncement({ courses, isAdmin, parents, colleges }: { courses: AnnounceCourse[]; isAdmin: boolean; parents: boolean; colleges?: boolean }) {
  const [course, setCourse] = useState(courses.length === 1 ? String(courses[0].course_id) : "");
  const [title, setTitle] = useState(""), [body, setBody] = useState("");
  const [choices, setChoices] = useState<NoticeChoices>(emptyChoices);
  // none: the whole course; otherwise only these batches (a teacher can choose only batches where they teach the course)
  const [chosen, setChosen] = useState<string[]>([]);
  const { pending, run, problem, said } = useAct();
  const cur = courses.find((c) => String(c.course_id) === course), batches = cur?.sections ?? [];
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (cur) run(() => postCourseAnnouncement(cur.course_id, cur.semester_id, title, body, chosen.map(Number), choices), () => { setTitle(""); setBody(""); setChosen([]); setChoices(emptyChoices); }); }}>
      <PickOne label="Course" placeholder="Course code or name" options={courses.map((c) => ({ value: String(c.course_id), label: `${c.code} ${c.name}`, help: `${c.students} students` }))} value={course} onChange={(v) => { setCourse(v); setChosen([]); }} />
      {batches.length > 1 && <Fld label="Send to">
        <Choices label="Send to" value={chosen.length ? "some" : "all"} onChange={([v]) => setChosen(v === "some" ? batches.map((b) => String(b.id)) : [])} options={[{ value: "all", label: "Whole course" }, { value: "some", label: "Chosen batches" }]} />
        {chosen.length > 0 && <div className="mt-3"><Choices many label="Batches" value={chosen} onChange={setChosen} options={batches.map((b) => ({ value: String(b.id), label: b.label }))} /></div>}</Fld>}
      <Fld label="Title" htmlFor="ca-t"><Input required id="ca-t" value={title} onChange={(e) => setTitle(e.target.value)} /></Fld>
      <Fld label="Message" htmlFor="ca-b"><Textarea required id="ca-b" rows={5} value={body} onChange={(e) => setBody(e.target.value)} /></Fld>
      <NoticeOptions value={choices} onChange={setChoices} colleges={colleges} />
      <p>Only students registered for this course this semester, its teachers{parents ? " and their parents" : ""} see it.</p>
      {problem ? <Note ok={false}>{problem}</Note> : said && !title && <Note ok>{said.text}</Note>}
      <Btn type="submit" kind="primary" disabled={pending || !cur || !title.trim() || !body.trim()}>{pending ? "Posting" : "Post to the course"}</Btn>
      {isAdmin && <Checkbox label="Parents also get course announcements" help="For the whole institution" checked={parents} disabled={pending} onChange={(e) => { const on = e.target.checked; run(() => setCourseAnnounceParents(on)); }} />}
    </form>
  );
}
