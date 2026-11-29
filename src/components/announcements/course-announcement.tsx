"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { postCourseAnnouncement, setCourseAnnounceParents } from "@/app/dashboard/announcements/course-actions";

export type AnnounceCourse = { course_id: number; semester_id: number; code: string; name: string; students: number };

// Announce to one course: its registered students (repeaters included), its teachers, and parents when the institution says so.
export function CourseAnnouncement({ courses, isAdmin, parents }: { courses: AnnounceCourse[]; isAdmin: boolean; parents: boolean }) {
  const [course, setCourse] = useState(courses[0]?.course_id ?? 0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const cur = courses.find((c) => c.course_id === course);
  return (
    <Card>
      <CardHeader title="Announce to a course" />
      <CardBody className="space-y-2 text-[13px]">
        <Select className="h-9 w-full text-[13px]" aria-label="Course" value={course} onChange={(e) => setCourse(Number(e.target.value))}>
          {courses.map((c) => <option key={c.course_id} value={c.course_id}>{c.code} {c.name} ({c.students} students)</option>)}
        </Select>
        <Input className="h-9 text-[13px]" aria-label="Course announcement title" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Textarea className="text-[13px]" rows={4} aria-label="Course announcement text" placeholder="What the course should know" value={body} onChange={(e) => setBody(e.target.value)} />
        <p className="text-[12px] text-ink-500">Only the students registered for this course this semester, its teachers{parents ? " and their parents" : ""} see it.</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={pending || !cur || !title.trim() || !body.trim()} onClick={() => start(async () => {
            const r = await postCourseAnnouncement(cur!.course_id, cur!.semester_id, title, body);
            setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
            if (r.ok) { setTitle(""); setBody(""); router.refresh(); }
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
  );
}
