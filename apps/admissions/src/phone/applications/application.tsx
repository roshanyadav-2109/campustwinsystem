import Link from "next/link";
import { Dial, Letter } from "@/components/dash/marks";

type N = React.ReactNode;
// One application on a phone: who, what to do next, how far it is, then the papers. Sections and forms are the page's own.
export function PhoneApplication(p: { name: string; no: string; marks: number | null; chip: N; quick: N; step: string; check: N; steps: [string, boolean][]; documents: N; fees: N; offer: N; selection: N; education: N; details: N; form: N; answers: N }) {
  const done = p.steps.filter(([, d]) => d).length;
  const next = p.steps.find(([, d]) => !d)?.[0];
  return (
    <div className="space-y-4">
      <section className="edge rounded-xl bg-white px-4 pb-4 pt-3 text-center">
        <div className="flex min-h-[44px] items-start justify-between">
          <Link href="/applications" aria-label="All applications" className="-ml-2 flex h-10 w-10 items-center justify-center rounded-md active:bg-cx-hover"><svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg></Link>
          {p.marks != null && <Dial value={p.marks} />}
        </div>
        <div className="-mt-8 flex justify-center"><Letter name={p.name} size={76} /></div>
        <h1 className="mt-3 break-words text-[21px] font-semibold leading-7 tracking-[-0.02em]">{p.name}</h1>
        <p className="text-[13px] text-cx-muted">{p.no}</p>
        <div className="mt-2.5 flex justify-center">{p.chip}</div>
        {p.quick}
      </section>
      <section className="edge rounded-xl bg-[#e9f3fe] p-4">
        <p className="text-[13px] text-cx-text-2">Next step</p>
        <p className="text-[17px] font-semibold leading-6">{p.step}</p>
        {p.check && <div className="mt-3 [&>button]:w-full">{p.check}</div>}
      </section>
      <section aria-label="Progress" className="edge rounded-xl bg-white p-4">
        <div className="mb-2.5 flex items-baseline justify-between gap-3 text-[14px]"><b className="font-semibold">{done} of {p.steps.length} done</b>{next && <span className="text-cx-muted">Not yet: {next.toLowerCase()}</span>}</div>
        <div aria-hidden="true" className="flex gap-1">{p.steps.map(([s, d]) => <span key={s} className={`h-2 flex-1 rounded-sm ${d ? (done === p.steps.length ? "bg-[#16a765]" : "bg-cx-blue") : "bg-[#e6eaf2]"}`} />)}</div>
      </section>
      {p.documents}
      {p.fees}
      {p.offer}
      {p.selection}
      {p.education}
      {p.details}
      {p.form}
      {p.answers}
    </div>
  );
}
