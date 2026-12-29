import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createGroup } from "./actions";

export const metadata = { title: "All institutions together" };
type G = { id: number; name: string; entities: number; head: boolean };

export default async function Groups() {
  const { db, org, isHead, isOwner } = await requireBooks();
  const { data } = await loose(db).rpc("my_groups");
  const list = (data ?? []) as G[];
  return (
    <div>
      <PageHeader title="All institutions together" sub="One trust, many institutions, each with its own books. Open a group to see consolidated figures with intercompany balances eliminated." />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Section flush>
          {list.length ? (
            <Table head={[{ label: "Group" }, { label: "Institutions", right: true }]}>
              {list.map((g) => <tr key={g.id}><td className={td}><Link href={`/groups/${g.id}`} className={linkCls}>{g.name}</Link></td><td className={`${td} text-right tabular-nums`}>{g.entities}</td></tr>)}
            </Table>
          ) : <Empty>No groups yet.</Empty>}
        </Section>
        {(isHead || isOwner) && (
          <Section title="New group" desc={`Owned by ${org.name}. You then add the entities (you must be finance head of each).`}>
            <ActionForm action={createGroup} reset className="space-y-3">
              <div><label htmlFor="name" className={labelCls}>Group name</label><input id="name" name="name" required maxLength={120} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Creating">Create group</Submit>
            </ActionForm>
          </Section>
        )}
      </div>
    </div>
  );
}
