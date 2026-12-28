import { YearPicker } from "@/components/year-picker";
import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { OFFER_STATUS, OFFER_TABS, OFFER_TONE, type OfferRow } from "@/lib/offers";
import { QUOTA, SEAT_CAT } from "@/lib/selection";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, Status, Chip, btnGhost, linkCls } from "@/components/ui";
import { Student } from "@/components/people";
import { FilterBox, Filters } from "@/components/dash/filter-box";
import { ActionForm, Submit } from "@/components/action-form";
import { offerAction } from "./actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneOffers } from "@/phone/offers/offers";

export const metadata = { title: "Offers" };
export const dynamic = "force-dynamic";

export default async function Offers({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const ctx = await requireOffice();
  const { status = "" } = await searchParams;
  const st = OFFER_TABS.some(([v]) => v === status) ? status : "";
  const { data } = await loose(ctx.db).rpc("offer_list", { p_org: ctx.org.id, p_status: st || null });
  const rows = (data ?? []) as OfferRow[];
  const canApprove = ctx.isHead && rows.some((o) => o.status === "waiting_approval");
  const approve = (o: OfferRow) => ctx.isHead && o.status === "waiting_approval" && (
    <ActionForm action={offerAction}>
      <input type="hidden" name="offer" value={o.id} /><input type="hidden" name="what" value="approve" /><input type="hidden" name="application" value={o.application_id} />
      <Submit className={btnGhost} pending="Approving">Approve</Submit>
    </ActionForm>
  );
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Offers"><YearPicker />
        <Link href="/selection/rounds" className={btnGhost}>Merit rounds</Link>
      </PageHeader>
      <Filters>
        <FilterBox name="status" label="Status" icon="pulse" value={st} options={OFFER_TABS.map(([v, l]): [string, string] => [v, v ? l : "All states"])} />
      </Filters>
      {phone && rows.length > 0 ? <PhoneOffers rows={rows} approve={approve} /> : <Section className="pt-4" flush>
        {rows.length ? (
          <Table head={[{ label: "Applicant" }, { label: "Application", hide: true }, { label: "Programme", hide: true }, { label: "Seat", hide: true }, { label: "Status" }, { label: "Accept by", hide: true }, { label: "Seat fee", hide: true }, ...(canApprove ? [{ label: <span className="sr-only">Approve</span>, right: true }] : [])]}>
            {rows.map((o) => (
              <tr key={o.id}>
                <td className={td}><Student href={`/offers/${o.id}`} name={o.full_name ?? "Unnamed"} small={<span title="Offer number">{o.offer_no}</span>} /></td>
                <td className={tdHide}><Link href={`/applications/${o.application_id}`} className={linkCls}>{o.app_no}</Link>{o.made_by_kind === "waitlist" && <span className="block text-[12px] text-cx-muted">From the waiting list</span>}</td>
                <td className={tdHide}>{o.programme}</td>
                <td className={tdHide}>{QUOTA[o.quota] ?? o.quota}<span className="block text-[12.5px] text-cx-muted">{SEAT_CAT[o.seat_category] ?? o.seat_category}</span></td>
                <td className={td}><Status tone={OFFER_TONE[o.status] ?? "off"}>{OFFER_STATUS[o.status] ?? o.status}</Status></td>
                <td className={`${tdHide} whitespace-nowrap`}>{fmtDate(o.status === "accepted" ? o.admit_by : o.expires_on)}{o.status === "accepted" && o.admit_by ? <span className="block text-[12px] text-cx-muted">to complete admission</span> : null}</td>
                <td className={tdHide}>{o.accept_fee ? <span className="flex flex-wrap items-center gap-2 tabular-nums">₹{o.accept_fee.toLocaleString("en-IN")}{o.fee_paid && <Chip tone="ok">Paid</Chip>}</span> : <span className="text-cx-faint">None</span>}</td>
                {canApprove && (
                  <td className={`${td} text-right`}>
                    {approve(o)}
                  </td>
                )}
              </tr>
            ))}
          </Table>
        ) : <Empty>{st ? "No offer in this state" : "No offers yet"}</Empty>}
      </Section>}
    </div>
  );
}
