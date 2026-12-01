import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, linkCls } from "@/components/ui";

export const metadata = { title: "Committee" };

const ROLE: Record<string, string> = { president: "President", vice_president: "Vice president", secretary: "Secretary", joint_secretary: "Joint secretary", treasurer: "Treasurer", member: "Member", patron: "Patron", other: "Other" };
const ORDER = ["president", "vice_president", "secretary", "joint_secretary", "treasurer", "patron", "member", "other"];

export default async function Committee() {
  const { db, org } = await requireSetUp();
  const l = loose(db);
  const [{ data: cs }, { data: ms }, { data: rs }] = await Promise.all([
    l.from("committee").select("id, name, description, is_public, slug").eq("org_id", org.id).order("name"),
    l.rpc("committee_roster", { p_org: org.id }),
    l.from("committee_meeting").select("id, committee_id, kind, held_on, title, resolution_no, minutes, file_key").eq("org_id", org.id).order("held_on", { ascending: false }).limit(60),
  ]);
  const members = (ms ?? []) as { committee_id: number; name: string; batch_year: number | null; role: string; role_title: string | null; term_start: string; term_end: string | null }[];
  const recs = (rs ?? []) as { id: number; committee_id: number; kind: string; held_on: string; title: string; resolution_no: string | null; minutes: string | null; file_key: string | null }[];
  return (
    <div className="space-y-4">
      <PageHeader title="Committee" sub="Who leads the alumni association and its chapters, with minutes and resolutions open to you." />
      {((cs ?? []) as { id: number; name: string; description: string | null; is_public: boolean; slug: string | null }[]).map((c) => (
        <Section key={c.id} title={c.name} desc={c.description ?? undefined} right={c.is_public && c.slug ? <a href={`/c/${c.slug}`} className={`text-[13px] ${linkCls}`}>Public page</a> : undefined}>
          <ul className="space-y-1.5">
            {members.filter((m) => m.committee_id === c.id).sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role)).map((m, i) => (
              <li key={i} className="text-[14.5px] text-cx-text">{m.name}{m.batch_year ? ` (${m.batch_year})` : ""} <span className="text-cx-muted">· {m.role_title ?? ROLE[m.role]}</span> <span className="text-[12.5px] text-cx-faint">· since {fmtDate(m.term_start)}{m.term_end ? `, term to ${fmtDate(m.term_end)}` : ""}</span></li>
            ))}
            {!members.some((m) => m.committee_id === c.id) && <li className="text-[13.5px] text-cx-muted">No current office-bearers listed.</li>}
          </ul>
          {recs.filter((r) => r.committee_id === c.id).length > 0 && (
            <div className="mt-4 border-t border-cx-line pt-3">
              <p className="mb-1.5 text-[13px] font-medium text-cx-text">Minutes and resolutions</p>
              <ul className="space-y-2">{recs.filter((r) => r.committee_id === c.id).map((r) => (
                <li key={r.id} className="text-[13.5px] text-cx-text-2"><span className="font-medium text-cx-text">{fmtDate(r.held_on)} · {r.resolution_no ? `${r.resolution_no}: ` : ""}{r.title}</span>
                  {r.file_key && <a href={`/api/committee-files?id=${r.id}`} className={`${linkCls} ml-2`}>Document</a>}
                  {r.minutes && <span className="block whitespace-pre-line text-[13px] text-cx-muted">{r.minutes.slice(0, 600)}{r.minutes.length > 600 ? "..." : ""}</span>}</li>
              ))}</ul>
            </div>
          )}
        </Section>
      ))}
      {!(cs ?? []).length && <Section><Empty>No committee has been set up yet.</Empty></Section>}
    </div>
  );
}
