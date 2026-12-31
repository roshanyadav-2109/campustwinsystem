import { ZOHO_ERRORS, ZohoMark, zohoHref } from "@/components/zoho-sign-in";
import { LoginForm } from "./login-form";
import { serviceClient, GOOGLE_ON, MICROSOFT_ON } from "@/lib/service";
import { SLUG_RE } from "@/lib/supabase-names";

export const metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  ...ZOHO_ERRORS,
  google_off: "Google sign-in is not available here yet. Use your email and password.",
  microsoft_off: "Microsoft sign-in is not available here yet. Use Google, or your email and password.",
  microsoft_failed: "Microsoft sign-in did not complete. Try again.",
  microsoft_cancelled: "Microsoft sign-in was cancelled.",
  microsoft_expired: "That Microsoft sign-in took too long. Try again.",
  microsoft_unverified: "Microsoft could not confirm that email address. Use a work or school account, or Google.",
  microsoft_not_registered: "This Microsoft account is not linked to any organisation yet. Ask your office to put this email on your staff record in CampusTwin.",
  google_failed: "Google sign-in did not complete. Try again.",
  google_not_registered: "This Google account is not linked to any organisation yet. Ask your office to put this email on your staff record in CampusTwin.",
};

// Google sign-in goes through the shared sign-in service, which signs people in
// to the live platform; it is shown only when this app runs on the live platform.
const GOOGLE = GOOGLE_ON();
const MICROSOFT = MICROSOFT_ON();

function MicrosoftMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 23 23" aria-hidden>
      <path fill="#f35325" d="M1 1h10v10H1z" /><path fill="#81bc06" d="M12 1h10v10H12z" /><path fill="#05a6f0" d="M1 12h10v10H1z" /><path fill="#ffba08" d="M12 12h10v10H12z" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  );
}

// An institution's own link: /login?org=<campustwin address> shows its name and logo (public details only).
type Brand = { name: string; logo: string | null };
async function brandFor(slug: string | undefined): Promise<Brand | null> {
  const s = (slug ?? "").toLowerCase();
  if (!SLUG_RE.test(s)) return null;
  try {
    const { data } = await serviceClient().from("school").select("name, short_name, logo_url").eq("slug", s).maybeSingle();
    const d = data as { name: string; short_name: string | null; logo_url: string | null } | null;
    if (!d) return null;
    return {
      name: d.short_name || d.name,
      logo: d.logo_url && /^https:\/\//.test(d.logo_url) ? d.logo_url : null,
    };
  } catch {
    return null;
  }
}

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; org?: string }> }) {
  const sp = await searchParams;
  const brand = await brandFor(sp.org);
  const next = sp.next ?? "/home";
  const zoho = await zohoHref(next);
  const problem = sp.error ? ERRORS[sp.error] ?? ERRORS.google_failed : null;
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 items-center gap-2.5 px-4 sm:px-6">
        {brand?.logo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brand.logo} alt="" className="h-7 w-auto max-w-[120px] rounded-[3px] bg-white object-contain p-0.5" />
        )}
        {brand ? <span className="text-[15px] font-semibold tracking-[-0.01em] text-cx-text">{brand.name}</span>
          // eslint-disable-next-line @next/next/no-img-element
          : <img src="/eternity-wordmark.webp" alt="Eternity" width={77} height={19} className="block h-[19px] w-auto" />}
        <span className={`text-[14px] text-cx-muted ${brand ? "ml-auto" : ""}`}>{brand ? "Eternity Operations" : "Operations"}</span>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-[12vh]">
        <div className="w-full max-w-[380px]">
          <h1 className="text-[24px] font-semibold leading-8 text-cx-text">Sign in</h1>
          <p className="mb-6 mt-1 text-[14px] text-cx-muted">Hostels, mess, transport, library, front desk, stores and facilities, for campus operations staff. Students, parents and teachers use CampusTwin.</p>
          {problem && <p role="alert" className="mb-4 rounded-[10px] bg-[#fdecec] px-3 py-2 text-[13px] text-cx-bad">{problem}</p>}
          <div className="space-y-4 rounded-[14px] bg-cx-block p-5">
            {(GOOGLE || MICROSOFT || zoho) && (
              <>
                {GOOGLE && (
                  <a href={`/auth/google/start?next=${encodeURIComponent(next)}`} className="flex h-10 w-full items-center justify-center gap-2 rounded-[10px] border border-cx-line-strong bg-white text-[13.5px] font-medium text-cx-text hover:bg-cx-raised">
                    <GoogleMark /> Continue with Google
                  </a>
                )}
                {MICROSOFT && (
                  <a href={`/auth/microsoft/start?next=${encodeURIComponent(next)}`} className="flex h-10 w-full items-center justify-center gap-2 rounded-[10px] border border-cx-line-strong bg-white text-[13.5px] font-medium text-cx-text hover:bg-cx-raised">
                    <MicrosoftMark /> Continue with Microsoft
                  </a>
                )}
                {zoho && <a href={zoho} className="flex h-10 w-full items-center justify-center gap-2 rounded-[10px] border border-cx-line-strong bg-white text-[13.5px] font-medium text-cx-text hover:bg-cx-raised"><ZohoMark /> Continue with Zoho</a>}
                <p className="text-[12px] leading-5 text-cx-muted">Recommended: Google and Microsoft accounts have their own 2-step verification.</p>
                <div className="flex items-center gap-3 text-[12px] text-cx-muted"><span className="h-px flex-1 bg-cx-line" />or use a password<span className="h-px flex-1 bg-cx-line" /></div>
              </>
            )}
            <LoginForm next={next} />
          </div>
          <p className="mt-4 text-[12.5px] leading-5 text-cx-muted">Signed in to another Eternity product on this browser? You are signed in here too.</p>
          <p className="mt-2 text-[12.5px] leading-5 text-cx-muted">Your login is your CampusTwin staff login. No login yet? Ask your office.</p>
          {brand && <p className="mt-6 text-[12px] text-cx-muted">Powered by Eternity</p>}
        </div>
      </main>
    </div>
  );
}
