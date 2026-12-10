import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { getItContext, PRODUCT_LABEL, STATUS_LABEL } from "@/lib/it";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";

type Row = { id: number; ref: string; title: string; product: string; priority: string; status: string; updated_at: string; created_by: string | null; replies: number; waiting_on_you: boolean };
const TONE: Record<string, string> = { waiting: "text-down font-medium", resolved: "text-ink-500", in_progress: "text-[#2a5ee0]", open: "text-ink-900" };
const day = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }).format(new Date(iso));

// Tickets to Eternity (0972): one list for the whole institution, every product.
export default async function ItTicketsPage() {
  const denied = await guardTab("/dashboard/it/tickets");
  if (denied) return denied;
  const ctx = await getItContext();
  if (!ctx) return null;
  const { data } = await (await createClient()).rpc("it_ticket_list" as never, { p_org: ctx.org } as never);
  const d = (data ?? {}) as { rows?: Row[]; error?: string };
  const rows = d.rows ?? [];
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Link href="/dashboard/it/tickets/new" className="rounded-sm bg-[#2a5ee0] px-3.5 py-2 text-[13.5px] font-medium text-white hover:bg-[#2350c4]">New ticket</Link>
      </div>
      {d.error ? <p className="text-[14px] text-down">{d.error}</p> : !rows.length ? (
        <Card><EmptyState title="No tickets yet" hint="Raise one from Issues, from the checker, or with New ticket." /></Card>
      ) : (
        <Card>
          <ul className="divide-y divide-hair">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/dashboard/it/tickets/${r.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-[#F5F9FE]">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-ink-900">{r.title}</p>
                    <p className="text-[12.5px] text-ink-500">{r.ref}, {PRODUCT_LABEL[r.product] ?? r.product}{r.priority !== "normal" ? `, ${r.priority}` : ""}{r.created_by ? `, by ${r.created_by}` : ""}, {r.replies} {r.replies === 1 ? "reply" : "replies"}</p>
                  </div>
                  <div className="text-right">
                    <p className={`text-[13px] ${TONE[r.status] ?? ""}`}>{STATUS_LABEL[r.status] ?? r.status}</p>
                    <p className="text-[12px] text-ink-500">{day(r.updated_at)}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
