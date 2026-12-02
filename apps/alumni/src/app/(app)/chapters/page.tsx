import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Status, linkCls, btnGhost, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { joinChapter } from "./actions";

export const metadata = { title: "Groups" };
const KIND: Record<string, string> = { city: "City", country: "Country", batch: "Batch", programme: "Programme", interest: "Interest", campus: "Campus" };
type Row = { id: number; name: string; kind: string; description: string | null; join_policy: string; status: string; members: number; my_status: string | null; my_role: string | null };

export default async function ChaptersPage() {
  const { db, org, memberId, isOfficeAdmin, isOwner } = await requireSetUp();
  const L = loose(db);
  if (memberId) await L.rpc("chapter_sync_me", { p_org: org.id });
  const { data } = await L.rpc("chapter_overview", { p_org: org.id });
  const rows = (data ?? []) as Row[];
  const mine = rows.filter((r) => r.my_status === "active"); const rest = rows.filter((r) => r.my_status !== "active");
  const Card = ({ r }: { r: Row }) => (
    <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
      <div className="min-w-0">
        <Link href={`/chapters/${r.id}`} className={`${linkCls} text-[15px]`}>{r.name}</Link>
        <p className="mt-0.5 text-[13px] text-cx-muted">{KIND[r.kind] ?? r.kind} · {r.members} member{r.members === 1 ? "" : "s"}{r.join_policy === "approval" ? " · by approval" : ""}{r.status === "archived" ? " · archived" : ""}{r.my_role === "admin" ? " · you are an admin" : ""}</p>
        {r.description && <p className="mt-1 text-[13.5px] text-cx-text-2">{r.description}</p>}
      </div>
      {r.my_status === "active" ? <Status tone="ok">Member</Status> : r.my_status === "pending" ? <Status tone="warn">Waiting for approval</Status> : r.my_status === "removed" ? <Status tone="off">Not available</Status> : memberId && r.status === "active" ? (
        <ActionForm action={joinChapter}><input type="hidden" name="id" value={r.id} /><Submit className={btnGhost} pending="Joining">{r.join_policy === "approval" ? "Ask to join" : "Join"}</Submit></ActionForm>
      ) : null}
    </li>
  );
  return (
    <div className="space-y-4">
      <PageHeader title="Groups" keep sub="Your batch, your city, your interests. Members only.">
        {(isOfficeAdmin || isOwner) && <Link href="/office/chapters" className={btnPrimary}>Manage groups</Link>}
      </PageHeader>
      <Section title="Your groups" flush>{mine.length ? <ul className="divide-y divide-cx-line">{mine.map((r) => <Card key={r.id} r={r} />)}</ul> : <Empty>{memberId ? "You have not joined a group yet." : "Groups are for verified alumni."}</Empty>}</Section>
      {rest.length > 0 && <Section title="More groups" flush><ul className="divide-y divide-cx-line">{rest.map((r) => <Card key={r.id} r={r} />)}</ul></Section>}
    </div>
  );
}
