import Link from "next/link";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type N = React.ReactNode;
type App = { id: number; application_id: number; full_name: string; programme: string | null; app_no: string | null };
// One scholarship on a phone: the numbers, then who applied. Each applicant's state sits at the right, what to do under the row.
export function PhoneScholarship<A extends App>({ name, value, chip, numbers, buttons, apps, state, about, acts }: {
  name: string; value: string; chip: N; numbers: [string, number][]; buttons: N; apps: A[]; state: (a: A) => N; about: (a: A) => N; acts: (a: A) => N;
}) {
  return (
    <div className="space-y-4">
      <section className="edge rounded-xl bg-white px-4 pb-4 pt-3">
        <div className="flex items-center justify-between gap-3">
          <Link href="/scholarships" aria-label="All scholarships" className="-ml-2 flex h-10 w-10 items-center justify-center rounded-md active:bg-cx-hover"><svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg></Link>
          {chip}
        </div>
        <h1 className="mt-1 break-words text-[21px] font-semibold leading-7 tracking-[-0.02em]">{name}</h1>
        <p className="text-[14px] text-cx-text-2">{value}</p>
        <div className="mt-3 flex divide-x divide-cx-line rounded-md bg-[#f6f7fb] py-2 text-center">
          {numbers.map(([l, n]) => <p key={l} className="flex-1"><span className="block text-[22px] font-semibold leading-7 tabular-nums">{n}</span><span className="block text-[12px] text-cx-text-2">{l}</span></p>)}
        </div>
        <div className="mt-3 flex gap-2.5 empty:hidden [&>button]:flex-1">{buttons}</div>
      </section>
      {apps.length ? (
        <PhoneGroup title="Applicants" count={apps.length}>
          {apps.map((a) => (
            <li key={a.id}>
              <ul><PhoneRow href={`/applications/${a.application_id}`} name={a.full_name} small={<span>{a.programme ?? a.app_no}</span>} end={state(a)} /></ul>
              <div className="px-4 pb-3">{about(a)}<div className="mt-2.5 flex gap-2.5 empty:hidden [&>button]:flex-1">{acts(a)}</div></div>
            </li>
          ))}
        </PhoneGroup>
      ) : <p className="edge rounded-xl bg-white px-4 py-10 text-center text-[13.5px] text-cx-text-2">Nobody has applied yet</p>}
    </div>
  );
}
