import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, Empty, Status, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { markGatewayChangesSeen } from "./actions";

export const metadata = { title: "Online payment changes" };
export const dynamic = "force-dynamic";

type Row = { id: number; at: string; actor_name: string | null; source: "finance" | "campustwin"; provider: string | null; mode: string | null; label: string | null;
  action: string; summary: string; alert: boolean; campus: string | null };
const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

// What the IT coordinator did to the payment gateways, in Eternity Finance and in CampusTwin (0991): when, who, which gateway, what changed.
// Key values are never kept here. Only the account owner and Finance Heads read it; a change to a live gateway also shows as a notice.
export default async function GatewayChanges() {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isHead) redirect("/home");
  const { data, error } = await loose(ctx.db).rpc("gateway_changes", { p_org: ctx.org.id, p_limit: 300 });
  const rows = ((data as { rows?: Row[] } | null)?.rows ?? []) as Row[];
  return (
    <div>
      <PageHeader title="Online payment changes" sub="What the IT coordinator changed on the payment gateways, here and in CampusTwin. Keys are never shown." />
      <div className="mb-3"><ActionForm action={markGatewayChangesSeen}><Submit className={btnGhost} pending="Saving">Mark live changes as seen</Submit></ActionForm></div>
      <Section flush>
        {error ? <Empty>The list could not be read.</Empty> : rows.length ? (
          <Table head={[{ label: "When" }, { label: "Who" }, { label: "Online payment" }, { label: "What changed" }]}>
            {rows.map((r) => (
              <tr key={r.id} className="align-top">
                <td className={`${td} whitespace-nowrap text-[12.5px]`}>{when(r.at)}</td>
                <td className={td}>{r.actor_name ?? "IT coordinator"}<span className="block text-[12px] text-cx-faint">{r.source === "campustwin" ? `CampusTwin${r.campus ? `, ${r.campus}` : ""}` : "Eternity Finance"}</span></td>
                <td className={td}>{r.label || r.provider}<span className="block text-[12px] text-cx-faint">{r.provider}, {r.mode === "live" ? "live" : "test mode"}</span></td>
                <td className={td}>{r.summary} {r.alert && <Status tone="warn">Live</Status>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing yet. The IT coordinator&apos;s gateway actions will be listed here.</Empty>}
      </Section>
    </div>
  );
}
