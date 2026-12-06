// The server half of Cloudflare Turnstile (components/turnstile.tsx): checks the form's answer once with Cloudflare. Off
// until the TURNSTILE_SECRET secret is set. If Cloudflare cannot be reached the person is let through (the edge rate limits
// still apply): a sign-up must not fail because of an outage elsewhere.
// The same file is in every product with public forms: change them all.
import { headers } from "next/headers";

export async function humanCheck(f: FormData): Promise<string | null> {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) return null;
  const token = String(f.get("cf-turnstile-response") ?? "");
  if (!token) return "Please wait a moment for the security check on this form to finish, then try again.";
  const ip = (await headers()).get("cf-connecting-ip") ?? "";
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body: new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }), signal: AbortSignal.timeout(5000),
    });
    const d = (await r.json()) as { success?: boolean; "error-codes"?: string[] };
    if (d.success) return null;
    console.warn(`turnstile: ${(d["error-codes"] ?? []).join(",")}`);
    return "The security check on this form did not pass. Please try again.";
  } catch {
    return null;
  }
}
