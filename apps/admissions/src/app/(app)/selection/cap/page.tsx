import { sessionOf } from "@/lib/session";
import { YearPicker } from "@/components/year-picker";
import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { CAP_STATUS, QUOTA, SEAT_CAT, type CapRow } from "@/lib/selection";
import { phoneText } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, Meter, btnPrimary, btnGhost, btnDanger, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { Student } from "@/components/people";
import { FilterBox, Filters } from "@/components/dash/filter-box";
import { CapImportForm } from "./import-form";
import { setCapStatus } from "../actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneCap } from "@/phone/selection/cap";

export const metadata = { title: "State counselling" };
export const dynamic = "force-dynamic";

const TONE = { allotted: "info", reported: "ok", not_reported: "bad", cancelled: "off" } as const;

// Seats given by the state's counselling (CAP): the head imports the list; the office marks who reported at the institute.
export default async function Cap({ searchParams }: { searchParams: Promise<{ programme?: string }> }) {
  const ctx = await requireOffice();
  const sp = await searchParams;
  const progId = /^\d{1,18}$/.test(sp.programme ?? "") ? Number(sp.programme) : null;
  const programmes = await programmesOf(ctx);
  let q = loose(ctx.db).from("cap_allotment").select("id, programme_id, round_label, cap_ref, full_name, email, phone, category, seat_category, quota, score, application_id, lead_id, status, reported_at")
    .eq("org_id", ctx.org.id).eq("cycle_id", (await sessionOf(ctx))?.id ?? -1);
  if (progId) q = q.eq("programme_id", progId);
  const { data } = await q.order("programme_id").order("round_label").order("full_name").limit(1000);
  const rows = (data ?? []) as CapRow[];
  const groups = new Map<string, CapRow[]>();
  for (const r of rows) { const k = `${r.programme_id}|${r.round_label}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  const prog = (id: number) => programmes.find((p) => p.id === id)?.name ?? "A programme";
  const act = (r: CapRow, status: string, label: string, cls = btnGhost) => (
    <ActionForm action={setCapStatus}>
      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value={status} />
      <Submit className={cls} pending="Saving">{label}</Submit>
    </ActionForm>
  );
  const actions = (r: CapRow) => ctx.isCounsellor && r.status !== "cancelled" && (
                          <div className="flex justify-end gap-2">
                            {r.status !== "reported" && <span className="hidden md:block">{act(r, "reported", "Reported")}</span>}
                            <Panel button="More" title={r.full_name} label={`Change status of ${r.full_name}`} className={btnGhost}>
                              <div className="flex flex-col items-start gap-3">
                                {r.status !== "reported" && act(r, "reported", "Reported")}
                                {r.status !== "not_reported" && act(r, "not_reported", "Did not report")}
                                {act(r, "cancelled", "Cancel the seat", btnDanger)}
                              </div>
                            </Panel>
                          </div>
                        );
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="State counselling"><YearPicker />
        {ctx.isHead && (
          <Panel button="Import list" title="Import an allotment list" className={btnPrimary}>
            <CapImportForm programmes={programmes.map((p) => ({ id: p.id, name: p.name }))} />
          </Panel>
        )}
      </PageHeader>
      <Filters>
        <FilterBox name="programme" label="Programme" icon="classes" value={progId ? String(progId) : ""} options={[["", "All programmes"], ...programmes.map((p): [string, string] => [String(p.id), p.name])]} />
      </Filters>
      {phone ? <PhoneCap groups={[...groups.entries()]} title={(r) => `${prog(r.programme_id)}, ${r.round_label}`} actions={actions} /> : <div className="space-y-4">
        {groups.size ? [...groups.entries()].map(([k, list]) => {
          const reported = list.filter((r) => r.status === "reported").length;
          return (
            <Section key={k} title={`${prog(list[0].programme_id)}, ${list[0].round_label}`} right={<span className="flex w-[200px] items-center gap-2 text-[12.5px] text-cx-muted">Reported<span className="flex-1"><Meter value={reported} of={list.length} label={`${reported} of ${list.length} reported`} /></span></span>} flush>
              <Table head={[{ label: "Student" }, { label: "Reference", hide: true }, { label: "Quota", hide: true }, { label: "Seat category", hide: true }, { label: "Score", right: true, hide: true }, { label: "Status" }, { label: "Linked to", hide: true }, ...(ctx.isCounsellor ? [{ label: "", right: true }] : [])]}>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td className={td}><Student name={r.full_name} small={phoneText(r.phone) || r.email} /></td>
                    <td className={tdHide}>{r.cap_ref}</td>
                    <td className={tdHide}>{QUOTA[r.quota] ?? r.quota}</td>
                    <td className={tdHide}>{SEAT_CAT[r.seat_category] ?? r.seat_category}</td>
                    <td className={`${tdHide} text-right tabular-nums`}>{r.score ?? ""}</td>
                    <td className={td}><Chip tone={TONE[r.status as keyof typeof TONE] ?? "off"}>{r.status === "reported" ? "Reported" : CAP_STATUS[r.status] ?? r.status}</Chip></td>
                    <td className={tdHide}>
                      {r.application_id ? <Link href={`/applications/${r.application_id}`} className={linkCls}>Application</Link>
                        : r.lead_id ? <Link href={`/leads/${r.lead_id}`} className={linkCls}>Enquiry</Link> : <span className="text-cx-faint">Not matched</span>}
                    </td>
                    {ctx.isCounsellor && (
                      <td className={`${td} text-right`}>
                        {actions(r)}
                      </td>
                    )}
                  </tr>
                ))}
              </Table>
            </Section>
          );
        }) : <Section><Empty>No allotment lists yet</Empty></Section>}
      </div>}
    </div>
  );
}
