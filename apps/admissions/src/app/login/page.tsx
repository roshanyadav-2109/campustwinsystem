import { ZOHO_ERRORS, ZohoMark, zohoHref } from "@/components/zoho-sign-in";
import { AuthFrame } from "@/components/auth-frame";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  ...ZOHO_ERRORS,
  google_off: "Google sign-in is not available here yet. Use your email and password.",
  google_failed: "Google sign-in failed. Try again.",
  microsoft_off: "Microsoft sign-in is not available here yet. Use your email and password.",
  microsoft_failed: "Microsoft sign-in failed. Try again.",
  microsoft_cancelled: "Microsoft sign-in was cancelled.",
  microsoft_expired: "That sign-in took too long. Try again.",
  microsoft_unverified: "Microsoft could not confirm this email is yours. Use your work or school account on that address, or sign in another way.",
  microsoft_not_registered: "This Microsoft account is not linked yet. Ask your administrator to add your email.",
  handoff: "That sign-in took too long or was opened in another browser. Try again.",
  google_not_registered: "This Google account is not linked yet. Ask your admissions head to add this position account.",
};

// Google sign-in goes through the shared sign-in service, which signs people in
// to the live platform; it is shown only when this app runs on the live platform.
const GOOGLE = process.env.GOOGLE_SIGNIN === "1";
const MICROSOFT = process.env.MICROSOFT_SIGNIN === "1";

function MicrosoftMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 23 23" aria-hidden>
      <path fill="#F25022" d="M1 1h10v10H1z" /><path fill="#7FBA00" d="M12 1h10v10H12z" /><path fill="#00A4EF" d="M1 12h10v10H1z" /><path fill="#FFB900" d="M12 12h10v10H12z" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  );
}

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; set?: string }> }) {
  const sp = await searchParams;
  const next = sp.next ?? "/home";
  const zoho = await zohoHref(next);
  const problem = sp.error ? ERRORS[sp.error] ?? (sp.error.startsWith("microsoft") ? ERRORS.microsoft_failed : ERRORS.google_failed) : null;
  const justSet = sp.set === "1";
  const other = "edge flex h-[52px] flex-1 items-center justify-center rounded-md bg-white hover:bg-cx-hover";
  return (
    <AuthFrame title="Log in to your account">
      {justSet && <p role="status" className="rounded-md bg-[#e1f8ec] px-3 py-2.5 text-center text-[13.5px]">Password saved. Sign in now.</p>}
      {problem && <p role="alert" className="rounded-md bg-[#ffe9ed] px-3 py-2.5 text-center text-[13.5px]">{problem}</p>}
      {(GOOGLE || MICROSOFT || zoho) && (
        <>
          <p className="-mt-4 text-center text-[13px] text-cx-muted">Log in using</p>
          <div className="flex gap-3">
            {GOOGLE && <a href={`/auth/google/start?next=${encodeURIComponent(next)}`} aria-label="Google" className={other}><GoogleMark /></a>}
            {MICROSOFT && <a href={`/auth/microsoft/start?next=${encodeURIComponent(next)}`} aria-label="Microsoft" className={other}><MicrosoftMark /></a>}
            {zoho && <a href={zoho} aria-label="Zoho" className={other}><ZohoMark /></a>}
          </div>
        </>
      )}
      <LoginForm next={next} />
    </AuthFrame>
  );
}
