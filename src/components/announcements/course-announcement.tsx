"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { emptyChoices, type NoticeChoices } from "@/lib/notice-types";
import { NoticeOptions } from "./notice-options";
import { postCourseAnnouncement, setCourseAnnounceParents } from "@/app/dashboard/announcements/course-actions";

export type AnnounceCourse = { course_id: number; semester_id: number; code: string; name: string; students: number; sections?: { id: number; label: string }[] };

// Announce to one course: its registered students (repeaters included), its teachers, and parents when the institution says so.
export function CourseAnnouncement({ courses, isAdmin, parents, colleges }: { courses: AnnounceCourse[]; isAdmin: boolean; parents: boolean; colleges?: boolean }) {
  const [course, setCourse] = useState(courses[0]?.course_id ?? 0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [choices, setChoices] = useState<NoticeChoices>(emptyChoices);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const cur = courses.find((c) => c.course_id === course);
  // "" = the whole course; otherwise only the ticked batches (a teacher can tick only batches where they teach the course)
  const [chosen, setChosen] = useState<number[]>([]);
  // phones: folded to one button above the notices, like the main notice form
  const [shown, setShown] = useState(false);
  const batches = cur?.sections ?? [];
  const flip = (id: number) => setChosen((cur0) => (cur0.includes(id) ? cur0.filter((x) => x !== id) : [...cur0, id]));
  return (
    <div>
    {!shown && <Button variant="subtle" className="h-12 w-full text-[15px] lg:hidden" onClick={() => setShown(true)}>+ Announce to a course</Button>}
    <Card className={shown ? undefined : "hidden lg:block"}>
      <CardHeader title="My courses" eyebrow="Announce to a course" />
      <CardBody className="space-y-2 text-[13px]">
        <Select required className="h-9 w-full text-[13px]" aria-label="Course" value={course} onChange={(e) => { setCourse(Number(e.target.value)); setChosen([]); }}>
          {courses.map((c) => <option key={c.course_id} value={c.course_id}>{c.code} {c.name} ({c.students} students)</option>)}
        </Select>
        {batches.length > 1 && (
          <fieldset className="rounded-sm border border-hair px-2.5 py-2">
            <legend className="px-1 text-[12px] font-semibold text-ink-900">Send to</legend>
            <label className="flex items-center gap-2"><input type="radio" name="course-aud" checked={chosen.length === 0} onChange={() => setChosen([])} /> Whole course (every registered student)</label>
            <label className="mt-1 flex items-center gap-2"><input type="radio" name="course-aud" checked={chosen.length > 0} onChange={() => setChosen(batches.map((b) => b.id))} /> Chosen batches</label>
            {chosen.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 pl-6">
                {batches.map((b) => <label key={b.id} className="flex items-center gap-1.5"><input type="checkbox" checked={chosen.includes(b.id)} onChange={() => flip(b.id)} />{b.label}</label>)}
                <button type="button" className="font-medium text-[#2a5ee0] hover:underline" onClick={() => setChosen(batches.map((b) => b.id))}>All my batches</button>
              </div>
            )}
          </fieldset>
        )}
        <Input required className="h-9 text-[13px]" aria-label="Course announcement title" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Textarea required className="text-[13px]" rows={4} aria-label="Course announcement text" placeholder="What the course should know" value={body} onChange={(e) => setBody(e.target.value)} />
        <NoticeOptions value={choices} onChange={setChoices} colleges={colleges} />
        <p className="text-[12px] text-ink-500">Only the students registered for this course this semester, its teachers{parents ? " and their parents" : ""} see it.</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={pending || !cur || !title.trim() || !body.trim()} onClick={() => start(async () => {
            const r = await postCourseAnnouncement(cur!.course_id, cur!.semester_id, title, body, chosen, choices);
            setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
            if (r.ok) { setTitle(""); setBody(""); setChosen([]); setChoices(emptyChoices); router.refresh(); }
          })}>Post to the course</Button>
          {msg && <span role={msg.ok ? "status" : "alert"} className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</span>}
        </div>
        {isAdmin && (
          <label className="flex items-center gap-2 border-t border-hair pt-2 text-[12px] text-ink-700">
            <input type="checkbox" checked={parents} disabled={pending} onChange={(e) => start(async () => {
              const r = await setCourseAnnounceParents(e.target.checked); setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); router.refresh();
            })} />
            Parents also get course announcements (whole institution)
          </label>
        )}
      </CardBody>
    </Card>
    </div>
  );
}
