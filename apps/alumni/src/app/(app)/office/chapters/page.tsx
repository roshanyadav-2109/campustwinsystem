import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, Status, linkCls, btnPrimary, btnGhost, inputCls, labelCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveChapter, syncBatches } from "../../chapters/actions";

export const metadata = { title: "Manage groups" };
const KINDS: [string, string][] = [["city", "City"], ["country", "Country"], ["batch", "Batch"], ["programme", "Programme"], ["interest", "Interest"], ["campus", "Campus"]];
type Row = { id: number; name: string; kind: string; join_policy: string; status: string; members: number; description: string | null; batch_year: number | null };

export default async function OfficeChapters() {
  const c = await requireSetUp();
  if (!c.isOffice) redirect("/home");
  const admin = c.isOfficeAdmin || c.isOwner;
  const { data } = await loose(c.db).rpc("chapter_overview", { p_org: c.org.id });
  const rows = (data ?? []) as Row[];
  return (
    <div className="space-y-4">
      <PageHeader title="Manage groups" sub="City, country, batch, programme, interest and campus groups.">
        <Link href="/chapters" className={btnGhost}>Member view</Link>
        {admin && <ActionForm action={syncBatches}><Submit className={btnGhost} pending="Making groups">Make batch groups from records</Submit></ActionForm>}
      </PageHeader>
      <Section flush>
        <Table head={[{ label: "Group" }, { label: "Type" }, { label: "Members" }, { label: "Joining" }, { label: "Status" }]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className={td}><Link href={`/chapters/${r.id}`} className={linkCls}>{r.name}</Link></td>
              <td className={td}>{KINDS.find((k) => k[0] === r.kind)?.[1] ?? r.kind}</td><td className={td}>{r.members}</td>
              <td className={td}>{r.join_policy === "open" ? "Open" : "Needs approval"}</td>
              <td className={td}>{r.status === "active" ? <Status tone="ok">Active</Status> : <Status tone="off">Archived</Status>}</td>
            </tr>
          ))}
        </Table>
      </Section>
      {admin && (
        <Section title="New group" desc="Chapter admins are chosen under Team and roles (a group, or a batch).">
          <ActionForm action={saveChapter} reset className="grid gap-3 sm:grid-cols-2">
            <div><label className={labelCls} htmlFor="name">Name</label><input id="name" name="name" required maxLength={120} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="kind">Type</label><select id="kind" name="kind" className={inputCls}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div className="sm:col-span-2"><label className={labelCls} htmlFor="description">About the group</label><textarea id="description" name="description" rows={2} maxLength={2000} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="join_policy">Joining</label><select id="join_policy" name="join_policy" className={inputCls}><option value="open">Anyone verified can join</option><option value="approval">A group admin approves</option></select></div>
            <div><label className={labelCls} htmlFor="programme">Programme (optional)</label><input id="programme" name="programme" maxLength={120} className={inputCls} /></div>
            <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Saving">Create group</Submit></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
