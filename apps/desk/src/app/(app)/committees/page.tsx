import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { KIND_LABEL, ROLE_LABEL } from "@/lib/statute";
import { PageHeader, Section, Empty, linkCls } from "@/components/ui";
import type { MeetingCommittee } from "@/lib/meetings";

import { Tabs } from "@/components/tabs";

export const metadata = { title: "Committees" };
export const dynamic = "force-dynamic";

type C = { id: number; name: string; kind: string; quorum: number; term_from: string | null; term_to: string | null; active: boolean };
type M = { committee_id: number; name: string; role: string; user_id: string | null; active: boolean };

export default async function Committees() {
  const { db, org, userId } = await requireSetUp();
  const l = loose(db);
  const [{ data: cs }, { data: ms }, { data: mine }] = await Promise.all([
    l.from("committee").select("id, name, kind, quorum, term_from, term_to, active").eq("org_id", org.id).eq("active", true).order("name"),
    l.from("committee_member").select("committee_id, name, role, user_id, active").eq("org_id", org.id).eq("active", true).order("role"),
    l.rpc("meeting_committees", { p_org: org.id }),
  ]);
  const meets = new Set(((mine ?? []) as MeetingCommittee[]).map((c) => c.id));
  const list = (cs ?? []) as C[];
  const members = (ms ?? []) as M[];
  return (
    <div>
      <PageHeader title="Committees" />
      <Tabs items={[{ href: "/meetings", label: "Meetings" }, { href: "/committees", label: "Members" }]} />
      <div className="grid gap-4 lg:grid-cols-2">
        {list.map((c) => (
          <Section key={c.id} title={c.name} desc={`${KIND_LABEL[c.kind] ?? "Committee"}, quorum ${c.quorum}${c.term_to ? `, term to ${fmtDate(c.term_to)}` : ""}`}>
            <ul className="space-y-1 text-[13.5px] text-cx-text-2">
              {members.filter((m) => m.committee_id === c.id).map((m, i) => (
                <li key={i}>{m.name}, {ROLE_LABEL[m.role] ?? m.role}{m.user_id === userId ? " (you)" : ""}</li>
              ))}
            </ul>
            {meets.has(c.id) && <p className="mt-3"><Link href={`/meetings?committee=${c.id}`} className={`${linkCls} text-[13px]`}>Meetings</Link></p>}
          </Section>
        ))}
        {!list.length && <Empty>No committees yet. A desk admin adds them in Settings.</Empty>}
      </div>
    </div>
  );
}
