import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { redirect } from "next/navigation";
import { fmtDate, employmentLabel, EMPLOYMENT_TYPES } from "@/lib/format";
import { REQ_STATUS } from "@/lib/recruit";
import { STAFF_CATEGORIES } from "@/lib/people";
import { loadLookups, nameOf } from "@/lib/lookups";
import { PageHeader, Section, Empty, Status, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { cancelRequisition, decideRequisition, raiseRequisition } from "../actions";

export const metadata = { title: "Requisitions" };

type Req = {
  id: number; title: string; department_id: number | null; designation_id: number | null; location_id: number | null; positions: number;
  employment_type: string; justification: string | null; needed_by: string | null; status: string; requested_by: string | null; decision_note: string | null; created_at: string;
};

export default async function Requisitions() {
  const ctx = await getCtx();
  const hr = ctx.roles.includes("hr_head") || ctx.roles.includes("hr_exec") || ctx.isAdmin;
  if (!hr && !ctx.isManager) redirect("/home");
  const db = loose(ctx.db);
  const canDecide = ctx.isHrHead || ctx.isOwner;
  const [{ data }, lk] = await Promise.all([
    db.from("requisition").select("*").eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(200),
    loadLookups(db, ctx.org.id),
  ]);
  const rows = (data ?? []) as Req[];

  return (
    <div>
      <PageHeader title="Requisitions" sub="A request to hire. Once approved, HR can open a post for it." />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
        <Section flush>
          {rows.length ? (
            <Table head={[{ label: "Post" }, { label: "Where" }, { label: "Needed" }, { label: "Status" }, { label: "" }]}>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-cx-line align-top">
                  <td className={td}>
                    <p className="font-medium text-cx-text">{r.title} <span className="font-normal text-cx-muted">× {r.positions}</span></p>
                    <p className="text-[12.5px] text-cx-muted">{employmentLabel(r.employment_type)}{r.justification ? ` · ${r.justification}` : ""}</p>
                    {r.decision_note && <p className="text-[12.5px] text-cx-muted">Note: {r.decision_note}</p>}
                  </td>
                  <td className={td}>{[nameOf(lk.departments, r.department_id), nameOf(lk.locations, r.location_id)].filter(Boolean).join(", ")}</td>
                  <td className={td}>{r.needed_by ? fmtDate(r.needed_by) : ""}</td>
                  <td className={td}><Status tone={r.status === "approved" ? "ok" : r.status === "pending" ? "warn" : "off"}>{REQ_STATUS[r.status]}</Status></td>
                  <td className={`${td} text-right`}>
                    {r.status === "pending" && canDecide && (
                      <ActionForm action={decideRequisition} className="flex flex-wrap items-center justify-end gap-2">
                        <input type="hidden" name="id" value={r.id} />
                        <input name="note" placeholder="Note (optional)" maxLength={500} className="w-36 rounded-md border border-cx-line-strong bg-cx-card px-2 py-1 text-[13px]" aria-label="Note" />
                        <button name="decision" value="approve" className={btnPrimary}>Approve</button>
                        <button name="decision" value="reject" className={btnGhost}>Decline</button>
                      </ActionForm>
                    )}
                    {r.status === "pending" && (hr || r.requested_by === ctx.userId) && (
                      <ActionForm action={cancelRequisition} className="mt-1"><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Cancelling">Cancel</Submit></ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No requisitions yet.</Empty>}
        </Section>

        <Section title="Raise a requisition">
          <ActionForm action={raiseRequisition} reset className="space-y-3">
            <div><label htmlFor="rq-title" className={labelCls}>Post</label><input id="rq-title" name="title" required maxLength={150} className={inputCls} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label htmlFor="rq-dept" className={labelCls}>Department</label>
                <select id="rq-dept" name="department_id" className={inputCls}><option value="">Any</option>{lk.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
              <div><label htmlFor="rq-des" className={labelCls}>Designation</label>
                <select id="rq-des" name="designation_id" className={inputCls}><option value="">Any</option>{lk.designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
              <div><label htmlFor="rq-loc" className={labelCls}>Location</label>
                <select id="rq-loc" name="location_id" className={inputCls}><option value="">Any</option>{lk.locations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
              <div><label htmlFor="rq-pos" className={labelCls}>Positions</label><input id="rq-pos" name="positions" type="number" min={1} max={500} defaultValue={1} className={inputCls} /></div>
              <div><label htmlFor="rq-type" className={labelCls}>Type</label>
                <select id="rq-type" name="employment_type" className={inputCls}>{EMPLOYMENT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div><label htmlFor="rq-cat" className={labelCls}>Category</label>
                <select id="rq-cat" name="staff_category" className={inputCls}><option value="">Not set</option>{STAFF_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            </div>
            <div><label htmlFor="rq-by" className={labelCls}>Needed by</label><input id="rq-by" name="needed_by" type="date" className={inputCls} /></div>
            <div><label htmlFor="rq-why" className={labelCls}>Why is this needed?</label><textarea id="rq-why" name="justification" rows={3} maxLength={1500} className={inputCls} /></div>
            <Submit className={btnPrimary} pending="Sending">Send for approval</Submit>
          </ActionForm>
        </Section>
      </div>
    </div>
  );
}
