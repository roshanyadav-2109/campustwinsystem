import Link from "next/link";
import { redirect } from "next/navigation";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST, amt } from "@/lib/format";
import { PAST_API, PAST_MAX_DAYS, PROVIDER_LABEL } from "@/lib/gateways";
import { PageHeader, Section, Empty, Table, td, linkCls } from "@/components/ui";
import { ImportStart, type Gateway } from "./client";

export const metadata = { title: "Import past payments" };
type Gw = { id: number; provider: string; label: string | null; mode: string; ready: boolean };
type B = { id: number; provider: string; mode: string; source: string; file_name: string | null; from_date: string | null; to_date: string | null; status: string; created_at: string; counts: { total?: number; amount?: number; new?: number; unmatched?: number } };
const STATUS: Record<string, string> = { fetching: "Not finished", staged: "Waiting for your confirmation", committed: "Imported", cancelled: "Cancelled" };

export default async function ImportPast({ searchParams }: { searchParams: Promise<{ gateway?: string }> }) {
  const ctx = await feeCtx("setup");
  if (!ctx.hasAny(["owner", "finance_head"])) redirect("/fees");
  const sp = await searchParams;
  const l = loose(ctx.db);
  const [{ data: list }, { data: batches }] = await Promise.all([
    l.rpc("fee_gw_list", { p_org: ctx.org.id }),
    l.from("gateway_import").select("id, provider, mode, source, file_name, from_date, to_date, status, created_at, counts").eq("org_id", ctx.org.id).neq("source", "notice").order("id", { ascending: false }).limit(25),
  ]);
  const gateways: Gateway[] = ((list ?? []) as Gw[]).map((g) => ({
    id: g.id, provider: g.provider, label: `${g.label ?? PROVIDER_LABEL[g.provider] ?? g.provider}${g.mode === "test" && g.provider !== "test" ? " (test mode)" : ""}`,
    api: !!PAST_API[g.provider], note: PAST_API[g.provider]?.note ?? "", ready: g.ready,
  }));
  const today = todayIST();
  const monthAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 864e5).toISOString().slice(0, 10);
  const chosen = gateways.find((g) => g.id === Number(sp.gateway))?.id ?? null;
  const rows = (batches ?? []) as B[];
  return (
    <div className="space-y-8">
      <PageHeader title="Bring in past payments" />
      {ctx.readOnly ? <p className="text-[13.5px] text-cx-muted">Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings.</p>
        : gateways.length ? <ImportStart gateways={gateways} chosen={chosen} today={today} monthAgo={monthAgo} maxDays={PAST_MAX_DAYS} />
          : <p className="text-[13.5px] text-cx-text-2">Connect a payment gateway first, under <Link href="/fees/gateways" className={linkCls}>Payment gateways</Link>.</p>}
      <Section flush title="Brought in earlier">
        {rows.length ? (
          <Table head={[{ label: "When" }, { label: "Online payment" }, { label: "Range or file" }, { label: "Payments", right: true }, { label: "Amount", right: true }, { label: "Status" }]}>
            {rows.map((b) => (
              <tr key={b.id}>
                <td className={td}><Link href={`/fees/gateways/import/${b.id}`} className={linkCls}>{fmtDate(b.created_at.slice(0, 10))}</Link></td>
                <td className={td}>{PROVIDER_LABEL[b.provider] ?? b.provider}</td>
                <td className={td}>{b.source === "csv" ? b.file_name : `${fmtDate(b.from_date)} to ${fmtDate(b.to_date)}`}</td>
                <td className={`${td} text-right tabular-nums`}>{b.counts.total ?? ""}</td>
                <td className={`${td} text-right tabular-nums`}>{b.counts.amount == null ? "" : amt(b.counts.amount)}</td>
                <td className={td}>{b.status === "staged" && !b.counts.new && !b.counts.unmatched ? "Nothing new" : STATUS[b.status]}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing imported yet.</Empty>}
      </Section>
    </div>
  );
}
