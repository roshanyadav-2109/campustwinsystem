import { redirect } from "next/navigation";
import { getOpsCtx, AREA_LABEL, type OpsArea } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td } from "@/components/ui";

export const metadata = { title: "Activity" };

type Row = { id: number; at: string; actor_name: string | null; area: string | null; action: string; entity: string | null; label: string | null };
const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

// Sensitive Operations actions (approvals, fee posts, write-offs ...) for the areas this person heads. Changes to units,
// staff and head roles are in CampusTwin's access log as well.
export default async function Audit() {
  const ctx = await getOpsCtx();
  if ((!ctx.admin || ctx.itOnly) && !ctx.readAreas.length) redirect(ctx.itOnly ? "/it" : "/home");
  const { data } = await loose(ctx.db).schema("ops").from("ops_audit").select("id, at, actor_name, area, action, entity, label").order("at", { ascending: false }).limit(200);
  const rows = (data ?? []) as Row[];
  return (
    <>
      <PageHeader title="Activity" sub="The latest 200 approvals, postings and write-offs in the areas you head." />
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "When" }, { label: "Who" }, { label: "Area" }, { label: "What" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${td} whitespace-nowrap`}>{when(r.at)}</td>
                <td className={td}>{r.actor_name}</td>
                <td className={td}>{r.area ? AREA_LABEL[r.area as OpsArea] ?? r.area : ""}</td>
                <td className={td}><span className="text-cx-text">{r.action}</span>{r.label ? ` · ${r.label}` : ""}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing yet.</Empty>}
      </Section>
    </>
  );
}
