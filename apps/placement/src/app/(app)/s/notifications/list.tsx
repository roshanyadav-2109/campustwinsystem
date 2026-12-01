import Link from "next/link";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { EMAIL_OFF_NOTE, type Notice } from "@/lib/notify";
import { PageHeader, Section, Empty, Dot, linkCls, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { readNotices } from "./actions";

// The in-app bell, shared by the student, recruiter and office pages (each page checks its own audience first).
export async function NoticeList({ c, prefix }: { c: Ctx; prefix: string }) {
  const { data } = await loose(c.db).from("notification").select("id, kind, ref, title, href, created_at, read_at")
    .eq("org_id", c.org.id).order("created_at", { ascending: false }).limit(100);
  const rows = (data ?? []) as Notice[];
  const unread = rows.filter((n) => !n.read_at).length;
  // links point at the audience's own pages; student links (/s/...) are only kept for students
  // the office's offer notices point at the offer itself (the stored link is the student's page)
  const officeRef = (n: Notice) => (prefix === "/office" && /^offer:\d+$/.test(n.ref ?? "") ? `/office/offers/${(n.ref ?? "").slice(6)}` : null);
  const href = (h: string | null) => (h && (h.startsWith(prefix) || (prefix === "/office" && h.startsWith("/office")))) ? h : null;
  return (
    <div className="max-w-[800px] space-y-4">
      <PageHeader title="Notifications" sub={EMAIL_OFF_NOTE}>
        {unread > 0 && <ActionForm action={readNotices}><Submit className={btnGhost}>Mark all read</Submit></ActionForm>}
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <ul className="divide-y divide-cx-line">
            {rows.map((n) => (
              <li key={n.id} className="flex items-start justify-between gap-3 px-5 py-3 text-[13.5px]">
                <span className="flex items-start gap-2">{!n.read_at && <span className="mt-1.5"><Dot tone="warn" /></span>}
                  {(officeRef(n) ?? href(n.href)) ? <Link href={(officeRef(n) ?? href(n.href))!} className={linkCls}>{n.title}</Link> : <span className="text-cx-text">{n.title}</span>}</span>
                <span className="shrink-0 text-[12.5px] text-cx-muted">{fmtWhen(n.created_at)}</span>
              </li>
            ))}
          </ul>
        ) : <Empty>Nothing yet.</Empty>}
      </Section>
    </div>
  );
}
