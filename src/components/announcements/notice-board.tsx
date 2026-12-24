"use client";
// The staff's notices: one table, the newest first, urgent ones on top. A notice opens at the side with its picture, and for the
// sender who has read it, the poll and the comments. Posting opens at the side too.
import { useEffect, useState } from "react";
import { cldImage } from "@/lib/cloudinary-url";
import type { NoticeExtra } from "@/lib/notice-types";
import { Facts, Records, usePanelOpen, type RecordRow } from "@/components/student/record-list";
import { Btn } from "@/ui/parts";
import { Icon, SidePanel } from "@/ui/kit";
import { AnnouncementForm } from "./announcement-form";
import { CourseAnnouncement } from "./course-announcement";
import { NoticeInteract } from "./notice-interact";

export type Notice = { id: number; from: string; date: string; time: string; title: string; body: string; audience: string; imageUrl?: string | null; extra: NoticeExtra | null };
const LABEL = { urgent: "Urgent", important: "Important" } as const;

/** The buttons of the page. "Post a notice" on Home comes here with #new-notice and finds the form open. */
export function PostNotice({ notice, course }: { notice: React.ComponentProps<typeof AnnouncementForm> | null; course: React.ComponentProps<typeof CourseAnnouncement> | null }) {
  const [open, setOpen] = usePanelOpen<"notice" | "course">(null);
  useEffect(() => { if (window.location.hash === "#new-notice") setOpen(notice ? "notice" : course ? "course" : null); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {course && <Btn kind={notice ? "secondary" : "primary"} aria-expanded={open === "course"} onClick={() => setOpen("course")}>Announce to a course</Btn>}
      {notice && <Btn kind="primary" icon="new" aria-expanded={open === "notice"} onClick={() => setOpen("notice")}>Post a notice</Btn>}
      <SidePanel open={!!open} onClose={() => setOpen(null)} title={open === "course" ? "Announce to a course" : "Post a notice"}>
        {open === "course" && course ? <CourseAnnouncement {...course} /> : open && notice && <AnnouncementForm {...notice} />}
      </SidePanel>
    </>
  );
}

export function NoticeBoard({ items }: { items: Notice[] }) {
  // what the person did in the open notice (a like, a vote, a comment) shows in the table straight away
  const [live, setLive] = useState<Record<number, Partial<NoticeExtra>>>({});
  const all = items.map((a) => (a.extra ? { ...a, extra: { ...a.extra, ...live[a.id] } } : a));
  const has = (k: "urgent" | "important") => all.some((a) => a.extra?.label === k), polls = all.some((a) => a.extra?.poll), liked = all.some((a) => a.extra?.reactions && a.extra.like + a.extra.ack > 0), talked = all.some((a) => a.extra?.comments && a.extra.comment_count > 0), marked = has("urgent") || has("important") || polls;
  const rows: RecordRow[] = all.map((a) => {
    const e = a.extra, isNew = !!e && !e.read && !e.sender;
    return {
      id: a.id, name: a.title, find: `${a.body} ${a.from} ${a.audience}`, tags: { show: [e?.label, e?.poll && "polls"].filter(Boolean).join("|") },
      cells: [a.date, <span key="t" className={isNew ? "font-semibold" : undefined}>{a.title}</span>, a.from, a.audience,
        ...(marked ? [e?.label === "urgent" ? <span key="l" className="kc-word"><Icon name="warning-circle" size={18} />Urgent</span> : e?.label ? LABEL[e.label] : e?.poll ? "Poll" : ""] : []),
        ...(liked ? [e?.reactions && e.like + e.ack > 0 ? e.like + e.ack : ""] : []), ...(talked ? [e?.comments && e.comment_count > 0 ? e.comment_count : ""] : [])],
      body: (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- already a sized image */}
          {a.imageUrl && <img src={cldImage(a.imageUrl, "c_limit,w_1000,q_auto,f_auto")} alt="" className="w-full rounded-[8px] object-contain" />}
          <p className="whitespace-pre-wrap">{a.body}</p>
          <Facts facts={[["From", a.from], ["For", a.audience], ["Sent", `${a.date}, ${a.time}`], ["Label", e?.label && LABEL[e.label]]]} />
          {e && <NoticeInteract key={a.id} id={a.id} extra={e} onChanged={(patch) => setLive((cur) => ({ ...cur, [a.id]: { ...cur[a.id], ...patch } }))} />}
        </>
      ),
    };
  });
  return (
    <Records label="Announcements" rows={rows} search="Search announcements" none="No announcements yet."
      columns={[{ label: "Date", width: "12%" }, { label: "Announcement" }, { label: "From", width: "15%" }, { label: "For", width: "18%", wide: true }, ...(marked ? [{ label: "Label", width: "11%" }] : []), ...(liked ? [{ label: "Reactions", align: "right" as const, width: "9%", wide: true }] : []), ...(talked ? [{ label: "Comments", align: "right" as const, width: "10%", wide: true }] : [])]}
      filters={marked ? [{ key: "show", label: "Show", options: [{ value: "", label: "All" }, ...(has("urgent") ? [{ value: "urgent", label: "Urgent" }] : []), ...(has("important") ? [{ value: "important", label: "Important" }] : []), ...(polls ? [{ value: "polls", label: "Polls" }] : [])] }] : []} />
  );
}
