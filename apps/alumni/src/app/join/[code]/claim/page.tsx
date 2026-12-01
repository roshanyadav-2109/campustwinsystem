import { notFound } from "next/navigation";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit, Toaster } from "@/components/action-form";
import { finishClaim, startClaim } from "./actions";

export const metadata = { title: "Claim your alumni record" };
export const dynamic = "force-dynamic";

export default async function Claim({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[a-z0-9]{6,20}$/.test(code)) notFound();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white"><span className="text-[15px] font-semibold">Eternity</span><span className="ml-2 text-[15px] text-white/70">Alumni</span></header>
      <main className="mx-auto w-full max-w-[560px] space-y-5 px-4 pb-16 pt-[6vh]">
        <h1 className="text-[24px] font-semibold leading-8 text-cx-text">Claim your alumni record</h1>
        <p className="text-[14px] text-cx-muted">Already on the institution&apos;s list under an old email? Tell us who you are and the email you want to use. The alumni office confirms it is you and gives you a code.</p>
        <ActionForm action={startClaim} className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
          <input type="hidden" name="code" value={code} />
          <div aria-hidden className="absolute -left-[9999px]"><label htmlFor="website">Website</label><input id="website" name="website" tabIndex={-1} autoComplete="off" /></div>
          <div><label htmlFor="full_name" className={labelCls}>Your full name, as the institution has it</label><input id="full_name" name="full_name" required maxLength={150} className={inputCls} /></div>
          <div><label htmlFor="email" className={labelCls}>The email you will sign in with</label><input id="email" name="email" type="email" required className={inputCls} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="roll_number" className={labelCls}>Roll number</label><input id="roll_number" name="roll_number" maxLength={40} className={inputCls} /></div>
            <div><label htmlFor="phone4" className={labelCls}>Or last 4 digits of the phone you gave</label><input id="phone4" name="phone4" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} className={inputCls} /></div>
          </div>
          <Submit className={`${btnPrimary} w-full`} pending="Sending">Send the claim</Submit>
        </ActionForm>
        <ActionForm action={finishClaim} className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
          <input type="hidden" name="code" value={code} />
          <p className="text-[14px] font-medium text-cx-text">Got a code from the office?</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="e2" className={labelCls}>Your email</label><input id="e2" name="email" type="email" required className={inputCls} /></div>
            <div><label htmlFor="claim_code" className={labelCls}>Six-digit code</label><input id="claim_code" name="claim_code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required className={inputCls} /></div>
          </div>
          <Submit className={`${btnPrimary} w-full`} pending="Checking">Confirm</Submit>
        </ActionForm>
      </main>
      <Toaster />
    </div>
  );
}
