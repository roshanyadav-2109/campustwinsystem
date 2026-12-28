import { PRODUCT } from "@/lib/auth/product";
import { Dial, Letter, SourceMark, StageChip } from "@/components/dash/marks";

const ROWS: [string, string, string, string, string][] = [["Aarav Mehta", "BBA", "google", "admitted", "Admitted"], ["Diya Nair", "B.Com", "instagram", "interested", "Interested"], ["Kabir Singh", "MBA", "whatsapp", "visit_booked", "Visit booked"]];

// The page frame of the sign-in family (owner, 28 Dec 2026: like Razorpay): the product on the left, the white sign-in side on the right.
// On a phone only the sign-in side shows.
export function AuthFrame({ title, sub, children, wide }: { title: string; sub?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh bg-white">
      <aside aria-hidden="true" className="relative hidden min-w-0 flex-1 flex-col justify-between overflow-hidden bg-[linear-gradient(160deg,#f4f9ff_0%,#e3f0ff_55%,#cfe4ff_100%)] p-12 lg:flex">
        <p className="text-[22px] font-semibold tracking-[-0.02em]">Eternity <span className="font-normal text-[#1f74dd]">{PRODUCT.name}</span></p>
        <div className="mx-auto w-full max-w-[560px]">
          <div className="edge rounded-xl bg-white p-5">
            <div className="flex">
              {[["141", "Enquiries"], ["74", "Interested"], ["24", "Applied"], ["8", "Admitted"]].map(([v, t], i) => (
                <div key={t} className="relative flex-1 text-center">
                  {i > 0 && <span className="absolute right-1/2 top-[13px] mr-[17px] h-[2px] w-[calc(100%-34px)] bg-cx-blue" />}
                  <span className={`relative mx-auto flex h-7 w-7 items-center justify-center rounded-full text-white ${i === 3 ? "bg-[#16a765]" : "bg-cx-blue"}`}><svg width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M2.5 6.4l2.4 2.3 4.6-5" /></svg></span>
                  <p className="mt-1.5 text-[17px] font-semibold tabular-nums">{v}</p><p className="text-[12.5px] text-cx-text-2">{t}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-4 grid grid-cols-[minmax(0,1fr)_170px] gap-4">
            <div className="edge divide-y divide-cx-line rounded-xl bg-white px-4 py-1">
              {ROWS.map(([name, prog, src, stage, label]) => <div key={name} className="flex items-center gap-3 py-2.5 text-[13px]"><Letter name={name} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{name}</span><span className="block text-[12.5px] text-cx-muted">{prog}</span></span><SourceMark kind={src} name={src} /><StageChip stage={stage}>{label}</StageChip></div>)}
            </div>
            <div className="edge flex flex-col items-center justify-center gap-2 rounded-xl bg-white p-4"><Dial value={82} /><p className="text-[13px] font-medium">Score</p></div>
          </div>
        </div>
        <p className="max-w-[520px] bg-[linear-gradient(90deg,#2784ee,#0b3f8f)] bg-clip-text text-[34px] font-semibold leading-[1.2] tracking-[-0.025em] text-transparent">Every enquiry followed, till the day they join</p>
      </aside>
      <main className={`relative flex w-full flex-col px-6 pb-8 pt-10 sm:px-[72px] sm:pt-[72px] lg:shadow-[-12px_0_40px_rgb(20_40_90/0.08)] ${wide ? "lg:w-[600px]" : "lg:w-[520px]"}`}>
        <div className="mx-auto flex w-full max-w-[460px] flex-1 flex-col lg:mx-0">
          <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#1f74dd] text-white" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"><path d="M12 5L2.5 9.5 12 14l9.5-4.5z" /><path d="M6.5 11.6v4.6c3 2.6 8 2.6 11 0v-4.6M21.5 9.5v5" /></svg></span>
          <p className="mt-5 text-[14px] text-cx-text-2">Welcome to <span className="font-semibold">Eternity {PRODUCT.name}</span></p>
          <h1 className="mt-2 text-[28px] font-semibold leading-[1.22] tracking-[-0.025em] sm:text-[32px]">{title}</h1>
          {sub && <p className="mt-2 text-[14px] leading-6 text-cx-text-2">{sub}</p>}
          <div className="mt-6 space-y-4">{children}</div>
        </div>
      </main>
    </div>
  );
}
