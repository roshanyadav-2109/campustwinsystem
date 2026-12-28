import { Status } from "@/components/ui";
import { OFFER_STATUS, OFFER_TONE, type OfferRow } from "@/lib/offers";
import { PhoneGroup, PhoneRow } from "@/phone/list";

/** Offers on a phone. An offer to approve has its button under the row. */
export function PhoneOffers({ rows, approve }: { rows: OfferRow[]; approve: (o: OfferRow) => React.ReactNode }) {
  return (
    <PhoneGroup>
      {rows.map((o) => {
        const act = approve(o);
        return (
          <li key={o.id}>
            <ul><PhoneRow href={`/offers/${o.id}`} name={o.full_name ?? "Unnamed"} small={<span>{o.programme}</span>} end={<Status tone={OFFER_TONE[o.status] ?? "off"}>{o.status === "waiting_approval" ? "To approve" : OFFER_STATUS[o.status] ?? o.status}</Status>} /></ul>
            {act && <div className="px-4 pb-3 [&_button]:w-full">{act}</div>}
          </li>
        );
      })}
    </PhoneGroup>
  );
}
