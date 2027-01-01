"use client";
// The staff's notices: one table, the newest first, urgent ones on top. A notice opens at the side with its picture, and for the
// sender who has read it, the poll and the comments. Posting opens at the side too.
import { Reactable } from "./reactions";
import { SenderFace } from "./sender-face";
import { Attachments, TitleWithClip, attachmentsOf } from "./attachments";
import type { NoticeUpload } from "@/lib/notice-files";
import { useEffect, useState } from "react";
import type { NoticeExtra } from "@/lib/notice-types";
import { Facts, Records, usePanelOpen, type RecordRow } from "@/components/student/record-list";
import { Btn } from "@/ui/parts";
import { Icon, SidePanel } from "@/ui/kit";
import { AnnouncementForm } from "./announcement-form";
import { CourseAnnouncement } from "./course-announcement";
import { NoticeInteract } from "./notice-interact";

export type Notice = { id: number; from: string; /** the staff member who sent it */ by?: number | null; date: string; time: string; title: string; body: string; audience: string; imageUrl?: string | null; files?: NoticeUpload[]; extra: NoticeExtra | null };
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
  const has = (k: "urgent" | "important") => all.some((a) => a.extra?.label === k), polls = all.some((a) => a.extra?.poll), talked = all.some((a) => a.extra?.comments && a.extra.comment_count > 0), marked = has("urgent") || has("important") || polls;
  const rows: RecordRow[] = all.map((a) => {
    const e = a.extra, isNew = !!e && !e.read && !e.sender;
    return {
      id: a.id, name: a.title,
      phone: { title: a.title, pic: <SenderFace id={a.by} from={a.from} />, on: a.date, act: "Open", chips: [{ text: a.from }, e?.label && { text: LABEL[e.label], tone: e.label === "urgent" ? "bad" : undefined }, e?.poll && { text: "Poll" }], unread: e ? isNew : undefined }, find: `${a.body} ${a.from} ${a.audience}`, tags: { show: [e?.label, e?.poll && "polls"].filter(Boolean).join("|") },
      cells: [<span key="d" className="whitespace-nowrap">{a.date}</span>, <Reactable key="t" id={a.id} extra={e} about={a.title} onChanged={(patch) => setLive((cur) => ({ ...cur, [a.id]: { ...cur[a.id], ...patch } }))}><TitleWithClip title={a.title} n={attachmentsOf(a).length} bold={isNew} /></Reactable>, a.from, a.audience,
        ...(marked ? [e?.label === "urgent" ? <span key="l" className="kc-word"><Icon name="warning-circle" size={18} />Urgent</span> : e?.label ? LABEL[e.label] : e?.poll ? "Poll" : ""] : []),
        ...(talked ? [e?.comments && e.comment_count > 0 ? e.comment_count : ""] : [])],
      body: (
        <>
          <p className="whitespace-pre-wrap">{a.body}</p>
          <Attachments items={attachmentsOf(a)} />
          <Facts facts={[["From", a.from], ["For", a.audience], ["Sent", `${a.date}, ${a.time}`], ["Label", e?.label && LABEL[e.label]]]} />
          {e && <NoticeInteract key={a.id} id={a.id} extra={e} onChanged={(patch) => setLive((cur) => ({ ...cur, [a.id]: { ...cur[a.id], ...patch } }))} />}
        </>
      ),
    };
  });
  return (
    <Records flow art="no-notices" label="Announcements" rows={rows} search="Search announcements" none="No announcements yet."
      columns={[{ label: "Date", width: "12%" }, { label: "Announcement" }, { label: "From", width: "16%" }, { label: "For", width: "16%", wide: true }, ...(marked ? [{ label: "Label", width: "11%" }] : []), ...(talked ? [{ label: "Comments", align: "right" as const, width: "10%", wide: true }] : [])]}
      filters={marked ? [{ key: "show", label: "Show", options: [{ value: "", label: "All" }, ...(has("urgent") ? [{ value: "urgent", label: "Urgent" }] : []), ...(has("important") ? [{ value: "important", label: "Important" }] : []), ...(polls ? [{ value: "polls", label: "Polls" }] : [])] }] : []} />
  );
}
