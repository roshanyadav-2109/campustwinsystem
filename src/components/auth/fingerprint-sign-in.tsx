"use client";
import { startAuthentication, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { fingerprintSignInOptions, fingerprintSignInVerify } from "@/app/fingerprint/actions";

/** "Sign in with fingerprint": the browser asks for the person's fingerprint or face (or a phone, by QR code). */
export async function fingerprintSignIn(next: string | null): Promise<{ ok: true; to: string } | { ok: false; error: string }> {
  if (!browserSupportsWebAuthn()) return { ok: false, error: "This browser can't use fingerprint sign-in. Use another way." };
  const o = await fingerprintSignInOptions();
  if (!o.ok) return o;
  let resp;
  try { resp = await startAuthentication({ optionsJSON: o.options }); }
  catch { return { ok: false, error: "Fingerprint sign-in was cancelled or didn't work. Try again, or use another way." }; }
  return fingerprintSignInVerify(resp, next);
}

export function FingerprintMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 11v3a6 6 0 0 1-1.2 3.6" />
      <path d="M8.5 13.5V11a3.5 3.5 0 0 1 7 0v2.5c0 2.2-.6 4.2-1.8 5.9" />
      <path d="M5 12a7 7 0 0 1 14 0c0 2.4-.4 4.7-1.4 6.8" />
      <path d="M5.3 15.2c-.2.9-.5 1.7-.9 2.6" />
      <path d="M8.5 20c.7-1 1.3-2.2 1.6-3.4" />
    </svg>
  );
}
