import Link from "next/link";
import { scholarCtx, loadDesk, SCHEME_KIND, SCHEME_STATUS, type Scheme } from "@/lib/scholarships";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost, Status, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveScheme, setSchemeStatus } from "./actions";

export const metadata = { title: "Scholarship schemes" };
const tone = (s: string) => (s === "open" ? "ok" : s === "closed" ? "off" : "warn") as "ok" | "off" | "warn";
const amountText = (s: Pick<Scheme, "amountKind" | "amount">) => (s.amountKind === "percent" ? `${s.amount}% of the fee` : amt(s.amount));

export default async function Schemes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await scholarCtx("all");
  const [desk, sp] = await Promise.all([loadDesk(ctx), searchParams]);
  const edit = desk.schemes.find((s) => String(s.id) === sp.edit);
  const canSet = ctx.isHeadOrOwner && ctx.caps.approve;
  return (
    <div>
      <PageHeader title="Scholarships" sub={canSet ? "Schemes your students can apply for" : "Schemes your students can apply for. Only the Finance Head sets them up."} />
      <Section title="Schemes" flush>
        {desk.schemes.length ? (
          <Table head={[{ label: "Scheme" }, { label: "Kind" }, { label: "Amount", right: true }, { label: "Seats" }, { label: "Fund", right: true }, { label: "Applications", right: true }, { label: "Awarded", right: true }, { label: "Paid", right: true }, { label: "Window" }, { label: "Status" }, { label: "" }]}>
            {desk.schemes.map((s) => (
              <tr key={s.id}>
                <td className={td}><span className="font-medium text-cx-text">{s.name}</span>{s.sponsorName && <span className="block text-[12px] text-cx-faint">{s.sponsorName}{s.fy ? `, ${s.fy}` : ""}</span>}</td>
                <td className={td}>{SCHEME_KIND[s.kind]}</td>
                <td className={`${td} text-right tabular-nums`}>{amountText(s)}</td>
                <td className={`${td} tabular-nums`}>{s.seats != null ? `${s.approved} of ${s.seats}` : s.approved}</td>
                <td className={`${td} text-right tabular-nums`}>{s.fund != null ? amt(s.fund) : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{s.applicants}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(s.awarded)}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(s.paid)}</td>
                <td className={td}>{s.opensOn || s.closesOn ? `${s.opensOn ? fmtDate(s.opensOn) : "now"} to ${s.closesOn ? fmtDate(s.closesOn) : "further notice"}` : "Any time"}</td>
                <td className={td}><Status tone={tone(s.status)}>{SCHEME_STATUS[s.status]}</Status></td>
                <td className={td}>
                  {canSet && (
                    <div className="flex items-center gap-3">
                      <Link href={`/scholarships?edit=${s.id}`} className={linkCls}>Edit</Link>
                      {(["draft", "open", "closed"] as const).filter((x) => x !== s.status).map((x) => (
                        <ActionForm key={x} action={setSchemeStatus}>
                          <input type="hidden" name="id" value={s.id} /><input type="hidden" name="status" value={x} />
                          <Submit className={linkCls} pending="Saving">{x === "open" ? "Open" : x === "closed" ? "Close" : "Back to draft"}</Submit>
                        </ActionForm>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No scholarship scheme yet.</Empty>}
      </Section>
      {canSet && (
        <div className="mt-4">
          <Section title={edit ? `Edit ${edit.name}` : "New scheme"} desc="A scheme stays hidden from students until you open it. Students apply from CampusTwin when your books are linked to it; your office can also enter applications.">
            <ActionForm key={edit?.id ?? "new"} action={saveScheme} reset={!edit} className="grid gap-3 sm:grid-cols-3">
              {edit && <input type="hidden" name="id" value={edit.id} />}
              <div><label className={labelCls} htmlFor="sc-name">Name</label><input id="sc-name" name="name" defaultValue={edit?.name} className={inputCls} required /></div>
              <div><label className={labelCls} htmlFor="sc-kind">Kind</label>
                <select required id="sc-kind" name="kind" defaultValue={edit?.kind ?? "merit"} className={inputCls}>{Object.entries(SCHEME_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="sc-sp">Sponsor</label>
                <select id="sc-sp" name="sponsor_id" defaultValue={edit?.sponsorId ?? ""} className={inputCls}><option value="">None</option>{desk.sponsors.filter((x) => x.active || x.id === edit?.sponsorId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="sc-fy">Year (for example 2026-27)</label><input id="sc-fy" name="fy" defaultValue={edit?.fy ?? ""} className={inputCls} placeholder="2026-27" /></div>
              <div><label className={labelCls} htmlFor="sc-ak">Given as</label>
                <select required id="sc-ak" name="amount_kind" defaultValue={edit?.amountKind ?? "amount"} className={inputCls}><option value="amount">An amount</option><option value="percent">A percent of the fee</option></select></div>
              <div><label className={labelCls} htmlFor="sc-amt">Amount or percent</label><input id="sc-amt" name="amount" inputMode="decimal" defaultValue={edit?.amount} className={inputCls} required /></div>
              <div><label className={labelCls} htmlFor="sc-seats">Seats (blank: no limit)</label><input id="sc-seats" name="seats" inputMode="numeric" defaultValue={edit?.seats ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="sc-fund">Fund (blank: no limit)</label><input id="sc-fund" name="fund_total" inputMode="decimal" defaultValue={edit?.fund ?? ""} className={inputCls} /></div>
              <div />
              <div><label className={labelCls} htmlFor="sc-from">Applications open on</label><input id="sc-from" type="date" name="opens_on" defaultValue={edit?.opensOn ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="sc-to">Applications close on</label><input id="sc-to" type="date" name="closes_on" defaultValue={edit?.closesOn ?? ""} className={inputCls} /></div>
              <div />
              <div className="sm:col-span-3"><label className={labelCls} htmlFor="sc-el">Who can apply</label><textarea id="sc-el" name="eligibility" rows={2} defaultValue={edit?.eligibility ?? ""} className={inputCls} /></div>
              <div className="sm:col-span-3"><label className={labelCls} htmlFor="sc-docs">Documents to bring (one per line)</label><textarea id="sc-docs" name="docs" rows={2} defaultValue={edit?.docs.join("\n") ?? ""} className={inputCls} /></div>
              <div className="flex gap-2"><Submit className={btnPrimary} pending="Saving">{edit ? "Save" : "Add scheme"}</Submit>{edit && <Link href="/scholarships" className={btnGhost}>Cancel</Link>}</div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
