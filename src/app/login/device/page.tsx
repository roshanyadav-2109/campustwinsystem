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
    <AuthShell title="Is this you?">
      <p className="mt-1.5 text-[14px]">You&apos;re signing in on a new phone or computer. Confirm with your Google or Microsoft account. We ask only once on this device.</p>
      <p className="mt-3 text-[14px] font-semibold">{pending.e}</p>
      {methods.length > 0 && (
        <div className="mt-5 grid gap-2">
          {methods.includes("google") && <a href={`/auth/google/start?${q}`} className={WAY}><span className={WAY_MARK}><GoogleMark /></span>Confirm with Google</a>}
          {methods.includes("microsoft") && <a href={`/auth/microsoft/start?${q}`} className={WAY}><span className={WAY_MARK}><MicrosoftMark /></span>Confirm with Microsoft</a>}
        </div>
      )}
      {/* email-code fallback goes here once an email provider is picked (EMAIL_CODE_CONFIRM in src/lib/auth/pin.ts) */}
      <p className="mt-6 rounded-[8px] bg-[#f1f1f1] px-4 py-3 text-[14px] leading-5 text-[#17181b]">
        {methods.length > 0 ? <>Your email isn&apos;t a Google or Microsoft account? {DEVICE_UNCONFIRMED_TEXT}</> : DEVICE_UNCONFIRMED_TEXT}
      </p>
      <p className="mt-6 text-[13px]"><a href={`/login?next=${encodeURIComponent(next)}`} className="text-cx-muted underline">Back to sign in</a></p>
    </AuthShell>
  );
}
