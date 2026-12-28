import Link from "next/link";
import { Chip, type Tone } from "@/components/ui";
import { PhoneFrame } from "@/phone/public/frame";
import { Steps } from "@/app/apply/[code]/portal-frame";

type N = React.ReactNode;
// One application on a phone: where it stands, then what is waiting for the applicant. Once sent, the answers fold away at the end.
export function PhoneApplication(p: { name: string; back: string; title: string; no: string | null; closes: string | null; state: { tone: Tone; text: string }; steps: [string, boolean][] | null; open: boolean;
  note: string | null; instructions: string | null; form: N; documents: N; tests: N; offer: N; scholarships: N; loans: N }) {
  return (
    <PhoneFrame name={p.name}>
      <section className="edge rounded-xl bg-white px-3 pb-4 pt-2">
        <div className="flex items-center justify-between">
          <Link href={p.back} aria-label="Your applications" className="flex h-10 w-10 items-center justify-center rounded-md active:bg-cx-hover"><svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg></Link>
          <Chip tone={p.state.tone}>{p.state.text}</Chip>
        </div>
        <h1 className="mt-1 text-center text-[19px] font-semibold leading-7 tracking-[-0.02em]">{p.title}</h1>
        <p className="text-center text-[13px] text-cx-muted">{p.no ?? (p.closes ? `Closes ${p.closes}` : "")}</p>
        {p.steps && <div className="mt-4"><Steps items={p.steps} /></div>}
      </section>
      {p.note && <p role="status" className="rounded-lg bg-[#fff1f3] px-4 py-3 text-[14px] text-cx-bad">{p.note}</p>}
      {p.open ? (
        <div>
          {p.instructions && <p className="mb-4 whitespace-pre-line rounded-lg bg-[#f6f7fb] px-4 py-3 text-[14px] leading-6 text-cx-text-2">{p.instructions}</p>}
          {p.form}
          {p.documents}
        </div>
      ) : (
        <div>
          {p.offer}
          {p.tests}
          {p.documents}
          {p.scholarships}
          {p.loans}
          <details className="mt-4">
            <summary className="edge flex h-12 cursor-pointer list-none items-center justify-center rounded-md text-[15px] font-medium active:bg-[#f1f7ff]">See what you sent</summary>
            <div className="mt-4">{p.form}</div>
          </details>
        </div>
      )}
    </PhoneFrame>
  );
}
