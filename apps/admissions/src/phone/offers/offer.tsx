import Link from "next/link";
import { Letter } from "@/components/dash/marks";

type N = React.ReactNode;
// One offer on a phone: who, what to do next, then the offer itself. Buttons and sections are the page's own.
export function PhoneOffer(p: { name: string; no: string; chip: N; step: string; hints: N; acts: N; steps: [string, boolean][]; ended: boolean; admit: N; offer: N; student: N; more: N }) {
  const done = p.steps.filter(([, d]) => d);
  return (
    <div className="space-y-4">
      <section className="edge rounded-xl bg-white px-4 pb-4 pt-3 text-center">
        <Link href="/offers" aria-label="All offers" className="-ml-2 flex h-10 w-10 items-center justify-center rounded-md active:bg-cx-hover"><svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg></Link>
        <div className="-mt-6 flex justify-center"><Letter name={p.name} size={76} /></div>
        <h1 className="mt-3 break-words text-[21px] font-semibold leading-7 tracking-[-0.02em]">{p.name}</h1>
        <p className="text-[13px] text-cx-muted">{p.no}</p>
        <div className="mt-2.5 flex justify-center">{p.chip}</div>
        {p.more && <div className="mt-4 flex flex-wrap justify-center gap-2.5">{p.more}</div>}
      </section>
      <section className="edge rounded-xl bg-[#e9f3fe] p-4">
        <p className="text-[13px] text-cx-text-2">Next step</p>
        <p className="text-[17px] font-semibold leading-6">{p.step}</p>
        {p.hints}
        <div className="mt-3 flex flex-col gap-2.5 empty:hidden [&_button]:w-full">{p.acts}</div>
      </section>
      <section aria-label="Progress" className="edge rounded-xl bg-white p-4">
        <div className="mb-2.5 flex items-baseline justify-between gap-3 text-[14px]"><b className="font-semibold">{done[done.length - 1]?.[0]}</b><span className="text-cx-muted">Step {done.length} of {p.steps.length}</span></div>
        <div aria-hidden="true" className="flex gap-1">{p.steps.map(([s, d], i) => <span key={s} className={`h-2 flex-1 rounded-sm ${!d ? "bg-[#e6eaf2]" : p.ended && i === p.steps.length - 1 ? "bg-cx-bad" : done.length === p.steps.length && !p.ended ? "bg-[#16a765]" : "bg-cx-blue"}`} />)}</div>
      </section>
      {p.admit}
      {p.offer}
      {p.student}
    </div>
  );
}
