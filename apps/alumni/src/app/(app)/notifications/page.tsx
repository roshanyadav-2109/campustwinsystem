import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { readNotifications } from "../engage-actions";

export const metadata = { title: "Notifications" };

const WHERE: Record<string, (ref: string) => string> = {
  announcement: () => "/news", newsletter: () => "/news", survey: (r) => `/surveys/${r}`, message: (r) => `/messages/${r}`, election: (r) => `/elections/${r}`,
  achievement_approved: () => "/news", achievement_rejected: () => "/news", mentor_paired: () => "/mentoring", confirm_details: () => "/profile", election_nomination: () => "/elections",
};

export default async function Notifications() {
  const { db, org, memberId } = await requireSetUp();
  const { data } = memberId ? await loose(db).from("notification").select("id, kind, ref, title, created_at, read_at").eq("org_id", org.id).order("created_at", { ascending: false }).limit(60) : { data: [] };
  const rows = (data ?? []) as { id: number; kind: string; ref: string; title: string; created_at: string; read_at: string | null }[];
  return (
    <div>
      <PageHeader title="Notifications" sub="News, surveys, elections and messages for you. Email is switched off, so this is where they appear.">
        {rows.some((r) => !r.read_at) && <ActionForm action={readNotifications}><Submit className={btnGhost}>Mark all as read</Submit></ActionForm>}
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <ul className="divide-y divide-cx-line">
            {rows.map((n) => {
              const href = WHERE[n.kind]?.(n.ref);
              return (
                <li key={n.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className={`text-[14px] ${n.read_at ? "text-cx-text-2" : "font-semibold text-cx-text"}`}>{href ? <Link href={href} className="hover:underline">{n.title}</Link> : n.title}</p>
                    <p className="text-[12px] text-cx-faint">{fmtWhen(n.created_at)}</p>
                  </div>
                  {!n.read_at && <ActionForm action={readNotifications}><input type="hidden" name="id" value={n.id} /><Submit className={btnQuiet}>Mark read</Submit></ActionForm>}
                </li>
              );
            })}
          </ul>
        ) : <Empty>Nothing yet.</Empty>}
      </Section>
    </div>
  );
}
