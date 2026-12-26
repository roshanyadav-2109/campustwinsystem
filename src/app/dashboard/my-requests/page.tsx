import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { MY_STATUS, day } from "@/components/linkd/request-views";
import { Btn, PageHead } from "@/ui/parts";
import { Icon } from "@/ui/kit";
import { FactBlocks, None, PanelButton, Records } from "@/components/student/record-list";
import { AskPanel } from "@/components/student/ask-form";
import { createMyRequest } from "./actions";
import { MyThings, type Thing } from "./things";

type FieldDef = { key: string; label: string; kind: string; required: boolean; options: string[] | null; help: string | null };
type MyType = { id: number; name: string; description: string | null; confidential: boolean; fields: FieldDef[] };
type MyList = { can: boolean; on?: boolean; form_open?: boolean; types?: MyType[];
  rows?: { ref: string; type: string | null; status: string; subject: string | null; expected_by: string | null; created_at: string }[] };

// A student's or staff member's own requests to the institution's help desk (Eternity Desk link, 0590).
export default async function MyRequestsPage({ searchParams }: { searchParams: Promise<{ type?: string; add?: string }> }) {
  const denied = await guardTab("/dashboard/my-requests");
  if (denied) return denied;
  const sp = await searchParams;
  const typeId = Number(sp.type) || null;
  const supabase = await createClient();
  const [{ data }, { data: things }] = await Promise.all([
    supabase.rpc("desk_my_requests" as never, { p_product: "campustwin", p_org: null } as never),
    supabase.rpc("ops_my_things" as never), // null for students
  ]);
  const d = (data ?? { can: false }) as unknown as MyList;
  const held = (things ?? []) as unknown as Thing[];
  return (
    <>
      <Requests d={d} typeId={typeId} asking={sp.add === "1"} />
      {held.length > 0 && <div className="mt-9"><MyThings rows={held} /></div>}
    </>
  );
}

// The requests: what is waiting on them first in view, one table, and the form in the side panel.
function Requests({ d, typeId, asking }: { d: MyList; typeId: number | null; asking: boolean }) {
  const rows = d.rows ?? [], over = (s: string) => s === "resolved" || s === "closed";
  const waiting = rows.filter((r) => r.status === "waiting").length;
  const can = d.can && !!d.on, open = can && d.form_open !== false;
  return (
    <div>
      <PageHead title="My requests">
        <Btn href="/dashboard/new-request">Other requests</Btn>
        {open && <PanelButton label="Ask the office" icon="plus" startOpen={!!typeId || asking}><AskPanel types={d.types ?? []} first={typeId} action={createMyRequest} /></PanelButton>}
      </PageHead>
      {!d.can ? <None>Only students and staff can send requests.</None> : !d.on ? <None>Requests are not switched on yet.</None> : (
        <>
          {rows.length > 0 && (
            <FactBlocks facts={[["In progress", rows.filter((r) => !over(r.status)).length],
              ["Waiting on you", waiting > 0 && <span key="w" className="inline-flex items-center gap-2"><span className="text-down"><Icon name="warning-circle" size={18} /></span>{waiting}</span>],
              ["Done", rows.filter((r) => over(r.status)).length], ["New requests", d.form_open === false && "Closed for now"]]} />
          )}
          <Records art="no-requests" label="My requests" none={open ? "No requests yet." : "No requests yet. New requests are closed for now."}
            columns={[{ label: "Request" }, { label: "Type", width: "20%" }, { label: "Number", width: "14%", wide: true }, { label: "Sent", width: "13%" }, { label: "Expected by", width: "13%" }, { label: "Status", width: "15%" }]}
            filters={rows.length > 5 ? [{ key: "show", label: "Show", options: [{ value: "", label: "All" }, { value: "open", label: "In progress" }, { value: "over", label: "Done" }] }] : []}
            rows={rows.map((r) => ({
              id: r.ref, name: r.subject ?? r.type ?? "Request", href: `/dashboard/my-requests/${encodeURIComponent(r.ref)}`, tags: { show: over(r.status) ? "over" : "open" },
              cells: [r.subject ?? r.type ?? "Request", r.type ?? "", r.ref, day(r.created_at), day(r.expected_by),
                r.status === "waiting" ? <span key="s" className="kc-word"><Icon name="warning-circle" size={18} />{MY_STATUS.waiting}</span> : MY_STATUS[r.status] ?? r.status],
            }))} />
        </>
      )}
    </div>
  );
}
