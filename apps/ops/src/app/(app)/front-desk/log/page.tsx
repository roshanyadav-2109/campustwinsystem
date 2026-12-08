/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { gateScope, DESK_TABS, LOG_KIND, daysAgoIso } from "@/lib/frontdesk/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtTime } from "@/lib/format";
import { logAdd, logClose } from "../actions";
import { KeepFields } from "@/components/keep-fields";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Calls, couriers, keys" };

const CLOSE_LABEL: Record<string, string> = { enquiry: "Answered", call: "Done", courier_in: "Handed over", courier_out: "Picked up", key: "Key returned" };
const FILTERS = [["open", "Open"], ["all", "Last 30 days"], ["enquiry", "Enquiries"], ["call", "Calls"], ["courier_in", "Couriers in"], ["courier_out", "Couriers out"], ["key", "Keys"]] as const;

// The desk register: enquiries, phone messages, couriers in and out, keys handed out and back.
export default async function DeskLog({ searchParams }: { searchParams: Promise<{ u?: string; f?: string }> }) {
  const sp = await searchParams;
  const s = await gateScope(sp, "desk");
  if (!s.unit) return (<><PageHeader title="Calls, couriers, keys" /><Section><Empty>No front desk is assigned to you yet.</Empty></Section></>);
  const f = FILTERS.find(([k]) => k === sp.f)?.[0] ?? "open";
  let q = s.ldb.schema("ops").from("front_desk_log").select("id, kind, name, phone, subject, for_person, ref_no, detail, status, created_at, closed_at, close_note, by_staff")
    .eq("ops_unit_id", s.unit.id).order("created_at", { ascending: false }).limit(300);
  if (f === "open") q = q.eq("status", "open");
  else { q = q.gte("created_at", daysAgoIso(30)); if (f !== "all") q = q.eq("kind", f); }
  const { data } = await withPeople(s.ldb, q, [staffLink("by_staff", "by")]);
  const rows = (data ?? []) as any[];
  return (
    <>
      <PageHeader title="Calls, couriers, keys" sub="Everything the desk takes in or hands out, so nothing is forgotten at a change of shift." />
      <UnitSwitch units={s.units} current={s.unit.id} base="/front-desk/log" label="Desk" />
      <SectionTabs items={DESK_TABS(s.ctx.school.higherEd)} at="/front-desk/log" qs={s.qs} />
      {s.canAct && (
        <div className="mb-4">
          <Section title="Add to the register">
            <ActionForm action={logAdd} reset className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
              <input type="hidden" name="unit" value={s.unit.id} />
              <div><label className={labelCls} htmlFor="l-kind">What</label>
                <select id="l-kind" name="kind" className={inputCls}>{Object.entries(LOG_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="l-name">Name (caller, courier firm, who took the key)</label><input required id="l-name" name="name" maxLength={80} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="l-phone">Phone</label><input id="l-phone" name="phone" maxLength={16} inputMode="tel" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="l-sub">About (parcel, key name, question)</label><input id="l-sub" name="subject" maxLength={160} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="l-for">For whom</label><input id="l-for" name="for_person" maxLength={80} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="l-ref">Docket or key number</label><input id="l-ref" name="ref_no" maxLength={40} className={inputCls} /></div>
              <div className="sm:col-span-2"><label className={labelCls} htmlFor="l-det">Notes</label><input id="l-det" name="detail" maxLength={500} className={inputCls} /></div>
              <div className="flex items-end"><Submit className={btnPrimary}>Add</Submit></div>
              <KeepFields names={["kind"]} />
            </ActionForm>
          </Section>
        </div>
      )}
      <div className="mb-3 flex flex-wrap gap-1.5">
        {FILTERS.map(([k, l]) => (
          <Link key={k} href={`/front-desk/log${s.qs}&f=${k}`} aria-current={f === k ? "page" : undefined}
            className={`rounded-md border px-2.5 py-1 text-[13px] ${f === k ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2"}`}>{l}</Link>
        ))}
      </div>
      <Section flush>
        {!rows.length ? <Empty>Nothing here.</Empty> : (
          <Table head={[{ label: "When" }, { label: "What" }, { label: "Who" }, { label: "About" }, { label: "Status" }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}>{new Date(r.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} {fmtTime(r.created_at)}</td>
                <td className={td}>{LOG_KIND[r.kind] ?? r.kind}</td>
                <td className={td}>{r.name}{r.phone ? <span className="block text-[12.5px] text-cx-muted">{r.phone}</span> : null}</td>
                <td className={td}>{[r.subject, r.for_person ? `for ${r.for_person}` : null, r.ref_no ? `#${r.ref_no}` : null].filter(Boolean).join(" · ") || "—"}
                  {r.detail ? <span className="block text-[12.5px] text-cx-muted">{r.detail}</span> : null}</td>
                <td className={td}>{r.status === "open" ? <Status tone="warn">Open</Status> : <Status tone="off">{CLOSE_LABEL[r.kind] ?? "Closed"} {r.closed_at ? fmtTime(r.closed_at) : ""}</Status>}
                  {r.close_note ? <span className="block text-[12px] text-cx-muted">{r.close_note}</span> : null}</td>
                <td className={`${td} text-right`}>
                  {s.canAct && r.status === "open" && (
                    <ActionForm action={logClose} className="inline-flex gap-1">
                      <input type="hidden" name="id" value={r.id} />
                      <input name="note" maxLength={200} placeholder="Note" aria-label="Closing note" className={`${inputCls} !w-28`} />
                      <Submit className={btnGhost}>{CLOSE_LABEL[r.kind] ?? "Close"}</Submit>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}
