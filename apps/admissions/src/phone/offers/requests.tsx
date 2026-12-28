import { Status } from "@/components/ui";
import { REQUEST_STATUS, type RequestRow } from "@/lib/offers";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type Who = (r: RequestRow) => { name: string; asks: string };
/** Requests on a phone: the reason is shown, deciding is one button under it. */
export function PhoneRequests({ open, done, who, decide }: { open: RequestRow[]; done: RequestRow[]; who: Who; decide: (r: RequestRow) => React.ReactNode }) {
  return (
    <div className="space-y-4">
      {open.length > 0 && (
        <PhoneGroup title="Open" count={open.length}>
          {open.map((r) => {
            const w = who(r), act = decide(r);
            return (
              <li key={r.id}>
                <ul><PhoneRow href={`/applications/${r.application_id}`} name={w.name} small={<span className="font-medium">{w.asks}</span>} /></ul>
                <div className="px-4 pb-3">
                  <p className="break-words rounded-md bg-[#f6f7fb] px-3 py-2 text-[13.5px]">{r.reason}</p>
                  {act && <div className="mt-2.5 [&>button]:w-full">{act}</div>}
                </div>
              </li>
            );
          })}
        </PhoneGroup>
      )}
      {done.length > 0 && (
        <PhoneGroup title="Decided" count={done.length}>
          {done.map((r) => <PhoneRow key={r.id} href={`/applications/${r.application_id}`} name={who(r).name} small={<span>{who(r).asks}</span>} end={<Status tone={r.status === "approved" ? "ok" : "bad"}>{REQUEST_STATUS[r.status]}</Status>} />)}
        </PhoneGroup>
      )}
    </div>
  );
}
