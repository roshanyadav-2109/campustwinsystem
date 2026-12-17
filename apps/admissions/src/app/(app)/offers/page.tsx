import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { OFFER_STATUS, OFFER_TABS, OFFER_TONE, type OfferRow } from "@/lib/offers";
import { QUOTA, SEAT_CAT } from "@/lib/selection";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, Status, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { offerAction } from "./actions";

export const metadata = { title: "Offers" };
export const dynamic = "force-dynamic";

export default async function Offers({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const ctx = await requireOffice();
  const { status = "" } = await searchParams;
  const st = OFFER_TABS.some(([v]) => v === status) ? status : "";
  const { data } = await loose(ctx.db).rpc("offer_list", { p_org: ctx.org.id, p_status: st || null });
  const rows = (data ?? []) as OfferRow[];
  return (
    <div>
      <PageHeader title="Offers" sub="Seats offered to applicants in this admission cycle." />
      <nav className="mb-4 flex flex-wrap gap-1.5" aria-label="Status">
        {OFFER_TABS.map(([v, l]) => (
          <Link key={v} href={v ? `/offers?status=${v}` : "/offers"} aria-current={st === v ? "page" : undefined}
            className={`rounded-md border px-2.5 py-1 text-[13px] ${st === v ? "border-cx-text bg-cx-raised font-medium text-cx-text" : "border-cx-line text-cx-text-2 hover:bg-cx-raised"}`}>{l}</Link>
        ))}
      </nav>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Offer" }, { label: "Applicant" }, { label: "Programme" }, { label: "Quota and seat" }, { label: "Status" }, { label: "Accept by" }, { label: "Seat fee", right: true }, { label: "" }]}>
            {rows.map((o) => (
              <tr key={o.id}>
                <td className={td}><Link href={`/offers/${o.id}`} className={linkCls}>{o.offer_no}</Link>{o.made_by_kind === "waitlist" && <span className="block text-[12px] text-cx-muted">From the waiting list</span>}</td>
                <td className={td}><Link href={`/applications/${o.application_id}`} className={linkCls}>{o.full_name ?? "Unnamed"}</Link><span className="block text-[12.5px] text-cx-muted">{o.app_no}</span></td>
                <td className={td}>{o.programme}</td>
                <td className={td}>{QUOTA[o.quota] ?? o.quota}<span className="block text-[12.5px] text-cx-muted">{SEAT_CAT[o.seat_category] ?? o.seat_category}</span></td>
                <td className={td}><Status tone={OFFER_TONE[o.status] ?? "off"}>{OFFER_STATUS[o.status] ?? o.status}</Status></td>
                <td className={`${td} whitespace-nowrap`}>{fmtDate(o.status === "accepted" ? o.admit_by : o.expires_on)}{o.status === "accepted" && o.admit_by ? <span className="block text-[12px] text-cx-muted">to complete admission</span> : null}</td>
                <td className={`${td} text-right tabular-nums`}>{o.accept_fee ? `₹${o.accept_fee.toLocaleString("en-IN")}${o.fee_paid ? " paid" : ""}` : "None"}</td>
                <td className={`${td} text-right`}>
                  {ctx.isHead && o.status === "waiting_approval" && (
                    <ActionForm action={offerAction}>
                      <input type="hidden" name="offer" value={o.id} /><input type="hidden" name="what" value="approve" /><input type="hidden" name="application" value={o.application_id} />
                      <Submit className={btnPrimary} pending="Approving">Approve</Submit>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No offers here yet. Make offers from a published merit round, or from an application.</Empty>}
      </Section>
      {!rows.length && <p className="mt-3"><Link href="/selection/rounds" className={btnGhost}>Merit rounds</Link></p>}
    </div>
  );
}
