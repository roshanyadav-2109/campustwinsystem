import Link from "next/link";
import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { installGrievances, saveGrievanceSettings, saveChain } from "./actions";

export const metadata = { title: "Grievances" };

type Config = {
  editions: string[]; served: string[]; parents_higher_ed: boolean; open: number; overdue: number;
  chain: { edition: string; level: number; team_id: number; team: string }[];
  types: { id: number; name: string; active: boolean; confidential: boolean; anonymous_allowed: boolean; stage_days: number; editions: string[] | null; team: string | null; committee: string | null; route_by: string | null }[];
};
const ED: Record<string, string> = { school: "School", college: "College", university: "University" };
const FIRST: Record<string, string> = { department: "the student's head of department (if in Heads of department), else ", class_teacher: "the student's class teacher (if in Class teachers), else " };

// Student and parent grievances raised in CampusTwin (0905): which cell each kind goes to, how long before it moves up, the
// levels above the cells, and whether parents of college students may raise them. Staff are put in the cells from Teams
// (ordinary cells) and Committee setup (confidential cells).
export default async function Grievances() {
  const ctx = await requireAdmin();
  const db = loose(ctx.db);
  const [{ data }, { data: teams }] = await Promise.all([
    db.rpc("grievance_config", { p_org: ctx.org.id }),
    db.from("team_unit").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name"),
  ]);
  const c = data as Config | null;
  if (!c) return null;
  const teamList = (teams ?? []) as { id: number; name: string }[];
  const editions = [...new Set([...c.editions, ...c.served])].filter((e) => ED[e]);
  const higherEd = editions.some((e) => e !== "school");
  return (
    <div>
      <PageHeader title="Grievances" sub="Raised by students and parents in CampusTwin, handled here">
        <ActionForm action={installGrievances}><Submit className={btnGhost} pending="Adding">Add the ready-made set</Submit></ActionForm>
      </PageHeader>
      {c.served.length === 0 && <p className="mb-4 text-[13.5px] text-cx-muted">This help desk is not linked to a campus yet. The main admin links it in Settings, Campus links; students then see the grievance types for a school, college or university.</p>}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Open now" desc="Grievances you can see">
          <p className="text-[14px] text-cx-text">{c.open} open{c.overdue ? `, ${c.overdue} overdue at the top level` : ""}</p>
          <p className="mt-2 text-[13px] text-cx-muted">Each case first goes to the cell for its kind. If it is not resolved in the days set for that kind, it moves up one level and the case gets a note. Confidential cases never leave their committee: the chair is told, then the head of the institution is told that a case is overdue, without any detail.</p>
        </Section>
        {higherEd && (
          <Section title="Who can raise them">
            <ActionForm action={saveGrievanceSettings} className="space-y-3">
              <p className="text-[13px] text-cx-muted">Students can always raise grievances. Parents of school students can too.</p>
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="parents_higher_ed" defaultChecked={c.parents_higher_ed} className="h-4 w-4 accent-cx-text" /> Parents of college and university students can raise grievances</label>
              <Submit className={btnPrimary}>Save</Submit>
            </ActionForm>
          </Section>
        )}
      </div>

      {editions.map((e) => {
        const levels = c.chain.filter((x) => x.edition === e);
        return (
          <div key={e} className="mt-4">
            <Section title={`Moving up: ${ED[e]}`} desc="Level 1 is the cell for the kind of grievance. Leave a level empty to stop there.">
              <ActionForm action={saveChain} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <input type="hidden" name="edition" value={e} />
                {[2, 3, 4, 5].map((lv) => (
                  <div key={lv}><label htmlFor={`${e}-l${lv}`} className={labelCls}>Level {lv}</label>
                    <select id={`${e}-l${lv}`} name={`level_${lv}`} defaultValue={levels.find((x) => x.level === lv)?.team_id ?? ""} className={inputCls}>
                      <option value="">None</option>{teamList.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select></div>
                ))}
                <div className="sm:col-span-2 lg:col-span-4"><Submit className={btnGhost}>Save levels</Submit></div>
              </ActionForm>
            </Section>
          </div>
        );
      })}

      <div className="mt-4"><Section title="Kinds of grievance" desc="Rename, remove, change the days or allow filing without a name under Request types. Put staff in each cell under Teams or Committee setup." flush>
        {c.types.length === 0 ? <Empty>No grievance types yet. Add the ready-made set, or add a request type of kind Grievance.</Empty> : (
          <Table head={[{ label: "Kind" }, { label: "Goes to" }, { label: "Moves up after" }, { label: "For" }, { label: "" }]}>
            {c.types.map((t) => (
              <tr key={t.id} className={t.active ? "" : "opacity-60"}>
                <td className={td}>{t.name}{t.confidential ? <span className="ml-2 text-[12px] text-cx-muted">confidential</span> : null}{t.anonymous_allowed ? <span className="ml-2 text-[12px] text-cx-muted">can be anonymous</span> : null}</td>
                <td className={td}>{t.committee ? `${t.committee} (committee members only)` : `${t.route_by ? FIRST[t.route_by] ?? "" : ""}${t.team ?? "no team"}`}</td>
                <td className={td}>{t.stage_days} days</td>
                <td className={td}>{t.editions ? t.editions.map((x) => ED[x] ?? x).join(", ") : "All"}{t.active ? "" : ", not in use"}</td>
                <td className={`${td} text-right`}><Link href={`/settings/types?edit=${t.id}`} className={linkCls}>Edit</Link></td>
              </tr>
            ))}
          </Table>
        )}
      </Section></div>
      <p className="mt-3 text-[13px] text-cx-muted"><Link href="/settings/teams" className={linkCls}>Teams</Link> <Link href="/settings/committees" className={`${linkCls} ml-3`}>Committee setup</Link></p>
    </div>
  );
}
