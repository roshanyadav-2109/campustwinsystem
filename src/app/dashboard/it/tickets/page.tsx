import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { getItContext, PRODUCT_LABEL, STATUS_LABEL } from "@/lib/it";
import { Btn } from "@/ui/parts";
import { Records } from "@/components/student/record-list";
import { Line, State } from "@/components/student/records";
import { ItHead } from "@/components/it/head";

type Row = { id: number; ref: string; title: string; product: string; priority: string; status: string; updated_at: string; created_by: string | null; replies: number; waiting_on_you: boolean };
const PRIORITY: Record<string, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };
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
  const state = (r: Row) => <State kind={r.status === "resolved" ? "ok" : r.status === "waiting" ? "act" : "word"} word={STATUS_LABEL[r.status] ?? r.status} />;
  return (
    <div>
      <ItHead at="/tickets" actions={<Btn kind="primary" icon="plus" href="/dashboard/it/tickets/new">New ticket</Btn>} />
      {d.error ? <Line bad>{d.error}</Line> : (
        <Records art="no-tickets" label="Tickets to Eternity" none="No tickets yet." search="Title or number"
          filters={[{ key: "status", label: "Status", options: [{ value: "", label: "All" }, ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))] }]}
          columns={[{ label: "Ticket", width: "34%" }, { label: "Number", wide: true }, { label: "About" }, { label: "Priority", wide: true }, { label: "Asked by", wide: true }, { label: "Replies", align: "right" }, { label: "Last change" }, { label: "Status" }]}
          rows={rows.map((r) => ({ id: r.id, name: r.title, find: r.ref, href: `/dashboard/it/tickets/${r.id}`, tags: { status: r.status }, cells: [r.title, r.ref, PRODUCT_LABEL[r.product] ?? r.product, PRIORITY[r.priority] ?? r.priority, r.created_by, r.replies, day(r.updated_at), state(r)] }))} />
      )}
    </div>
  );
}
