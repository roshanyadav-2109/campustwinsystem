import { PhoneGroup, PhoneRow } from "@/phone/list";

type Req = { id: number; application_id: number; full_name: string; partner: string; amount: number; status: string };
type N = React.ReactNode;
/** Loan requests and partners on a phone. */
export function PhoneLoans<R extends Req, P extends { id: number; name: string; offer_text: string | null }>({ reqs, partners, state, update, mark, kind, actions }: {
  reqs: R[]; partners: P[]; state: (r: R) => N; update: (r: R) => N; mark: (name: string) => N; kind: (p: P) => string; actions: (p: P) => N;
}) {
  return (
    <div className="space-y-4">
      {reqs.length > 0 && (
        <PhoneGroup title="Asked" count={reqs.length}>
          {reqs.map((r) => {
            const act = update(r);
            return (
              <li key={r.id}>
                <ul><PhoneRow href={`/applications/${r.application_id}`} name={r.full_name} small={<span>₹{r.amount.toLocaleString("en-IN")}, {r.partner}</span>} end={state(r)} /></ul>
                {act && <div className="px-4 pb-3 [&>button]:w-full">{act}</div>}
              </li>
            );
          })}
        </PhoneGroup>
      )}
      {partners.length > 0 && (
        <PhoneGroup title="Partners" count={partners.length}>
          {partners.map((p) => (
            <li key={p.id}>
              <ul><PhoneRow name={p.name} mark={mark(p.name)} small={<span>{p.offer_text ?? kind(p)}</span>} /></ul>
              <div className="flex flex-wrap gap-2.5 px-4 pb-3 empty:hidden">{actions(p)}</div>
            </li>
          ))}
        </PhoneGroup>
      )}
    </div>
  );
}
