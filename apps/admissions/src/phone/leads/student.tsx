import { Icon } from "@/components/icons";
import Link from "next/link";
import { Dial, Letter } from "@/components/dash/marks";

type N = React.ReactNode;
// One student on a phone: who, what to do next, then what happened. The forms and lists are the page's own, only the layout is the phone's.
export function PhoneStudent(p: { name: string; no: string; score: number; step: string | null; late: boolean; at: number; steps: string[]; chips: N; notes: N; quick: N; callNow: N; changes: N; takeIt: N; activity: N; work: N; details: N; owner: N }) {
  return (
    <div className="space-y-4">
      {p.notes}
      <section className="edge rounded-xl bg-white px-4 pb-4 pt-3 text-center">
        <div className="flex items-center justify-between">
          <Link href="/leads" aria-label="All enquiries" className="-ml-2 flex h-10 w-10 items-center justify-center rounded-md active:bg-cx-hover"><Icon name="chevron-left" size={20} /></Link>
          <Dial value={p.score} />
        </div>
        <div className="-mt-8 flex justify-center"><Letter name={p.name} size={76} /></div>
        <h1 className="mt-3 break-words text-[21px] font-semibold leading-7 tracking-[-0.02em]">{p.name}</h1>
        <p className="text-[13px] text-cx-muted">{p.no}</p>
        <div className="mt-2.5 flex justify-center gap-2">{p.chips}</div>
        {p.quick}
        {p.takeIt && <div className="mt-3">{p.takeIt}</div>}
      </section>
      {p.step && (
        <section className="edge rounded-xl bg-[#e9f3fe] p-4">
          <p className="text-[13px] text-cx-text-2">Next step</p>
          <p className={`text-[17px] font-semibold leading-6 ${p.late ? "text-cx-bad" : ""}`}>{p.step}</p>
          {p.callNow && <div className="mt-3">{p.callNow}</div>}
        </section>
      )}
      <section aria-label="Journey" className="edge rounded-xl bg-white p-4">
        <div className="mb-2.5 flex items-baseline justify-between text-[14px]"><b className="font-semibold">{p.steps[p.at]}</b><span className="text-cx-muted">Step {p.at + 1} of {p.steps.length}</span></div>
        <div aria-hidden="true" className="flex items-end gap-1">{p.steps.map((s, i) => <span key={s} style={{ height: 12 + (i * 44) / Math.max(1, p.steps.length - 1) }} className={`flex-1 rounded-t-[4px] ${i <= p.at ? (p.at === p.steps.length - 1 ? "bg-[#16a765]" : "ai-tile") : "bg-[#e6eaf2]"}`} />)}</div>
        {p.changes && <div className="mt-4 grid grid-cols-2 gap-2.5 [&>button]:w-full">{p.changes}</div>}
      </section>
      {p.activity}
      {p.work}
      {p.details}
      {p.owner}
    </div>
  );
}
