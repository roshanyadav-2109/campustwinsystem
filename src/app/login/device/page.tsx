import { cookies, headers } from "next/headers";
import { safeNext } from "@/lib/safe-next";
import { slugFromHost } from "@/lib/host-slug";
import { signInOptions } from "@/app/auth/complete-sign-in";
import { AuthShell } from "@/components/auth/shell";
import { GoogleMark, MicrosoftMark, WAY, WAY_MARK } from "@/components/auth/marks";
import { DEVICE_UNCONFIRMED_TEXT, PIN_PENDING_COOKIE, readPending } from "@/lib/auth/pin";

const OUTLINE = "flex h-10 w-full items-center justify-center rounded-[8px] border border-[#17181b] bg-white text-[14px] font-semibold text-[#17181b] transition-colors hover:bg-[#f4f4f4]";

// A right PIN on a browser this login hasn't used before (1062): confirm it once with the Google or Microsoft account of the
// same email; the return (src/app/auth/complete-sign-in.ts) remembers the browser and signs the person in.
export default async function ConfirmDevice({ searchParams }: { searchParams: Promise<{ next?: string; look?: string }> }) {
  // the demo build can preview this screen with ?look=1 (owner's design review); a demo has no Google / Microsoft sign-in
  const look = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && (await searchParams).look === "1";
  const pending = look ? { e: "parent.name@gmail.com" } : await readPending((await cookies()).get(PIN_PENDING_COOKIE)?.value);
  const next = safeNext((await searchParams).next);
  const host = (await headers()).get("host");
  if (!pending) {
    return (
      <AuthShell title="Sign in again">
        <p className="mt-3 text-[14px] leading-6 text-cx-text-2">This step took too long or was opened in another browser.</p>
        <a href={`/login?next=${encodeURIComponent(next)}`} className={`mt-6 ${OUTLINE}`}>Go to sign in</a>
      </AuthShell>
    );
  }
  // which of Google / Microsoft this institution allows (the demo environment has neither)
  const sandbox = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1";
  const slug = slugFromHost(host);
  const methods = look ? ["google", "microsoft"] : sandbox ? [] : !slug ? ["google", "microsoft"] : ((await signInOptions(host))?.methods ?? ["google", "microsoft"]);
  const q = `confirm=1&next=${encodeURIComponent(next)}`;
  return (
    <AuthShell title="">
      <div className="ct-step text-center">
        <h1 className="text-[26px] font-[680] leading-8 tracking-[-0.02em]">Is this you?</h1>
        <p className="mt-2 truncate text-[15px]">{pending.e}</p>
        {methods.length > 0 ? (<>
          <p className="mt-6 text-[14px]">New phone or computer. Confirm it once.</p>
          <div className="mt-3 grid gap-2">
            {methods.includes("google") && <a href={`/auth/google/start?${q}`} className={WAY}><span className={WAY_MARK}><GoogleMark /></span>Confirm with Google</a>}
            {methods.includes("microsoft") && <a href={`/auth/microsoft/start?${q}`} className={WAY}><span className={WAY_MARK}><MicrosoftMark /></span>Confirm with Microsoft</a>}
          </div>
          <p className="mt-6 text-[14px]">Not a Google or Microsoft email? Ask your office for help.</p>
        </>) : <p className="mt-6 text-[14px]">{DEVICE_UNCONFIRMED_TEXT}</p>}
        {/* email-code fallback goes here once an email provider is picked (EMAIL_CODE_CONFIRM in src/lib/auth/pin.ts) */}
        <p className="mt-6 text-[13px]"><a href={`/login?next=${encodeURIComponent(next)}`} className="font-semibold underline underline-offset-[3px]">Back to sign in</a></p>
      </div>
    </AuthShell>
  );
}
