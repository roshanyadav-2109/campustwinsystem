import { createClient as createJs } from "@supabase/supabase-js";
import { clientIp, failed, lockedFor } from "@/lib/throttle";

export const metadata = { title: "Alumni card check", robots: { index: false } };
export const dynamic = "force-dynamic";

// Public check of an alumni ID card: name, batch and verified yes or no. Nothing else is ever shown. Wrong tokens are slowed down.
export default async function Check({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const key = `alumv:${await clientIp()}`;
  let r: { valid?: boolean; status?: string; name?: string; batch_year?: number; verified?: boolean; institution?: string } = { valid: false };
  if ((await lockedFor(key)) > 0) {
    return <Frame><p className="text-[14px] text-cx-text-2">Too many checks from this address. Please wait a little and try again.</p></Frame>;
  }
  if (/^[0-9a-f]{64}$/.test(token)) {
    const db = createJs(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false }, db: { schema: "alum" } });
    const { data } = await db.rpc("verify_card", { p_token: token });
    if (data) r = data as typeof r;
  }
  if (!r.name) await failed(key, 10);
  return (
    <Frame>
      {r.name ? (
        <>
          <p className={`text-[15px] font-semibold ${r.valid ? "text-cx-text" : "text-cx-bad"}`}>{r.valid ? "Valid alumni card" : r.status === "expired" ? "This card has expired" : "This card is no longer valid"}</p>
          <p className="mt-3 text-[20px] font-semibold text-cx-text">{r.name}</p>
          <p className="text-[14px] text-cx-text-2">Batch of {r.batch_year}{r.institution ? `, ${r.institution}` : ""}</p>
          <p className="mt-2 text-[13px] text-cx-muted">Verified alumnus: {r.verified ? "yes" : "no"}</p>
        </>
      ) : <p className="text-[14px] text-cx-text-2">This card was not found.</p>}
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white"><span className="text-[15px] font-semibold">Eternity</span><span className="ml-2 text-[15px] text-white/70">Alumni</span></header>
      <main className="mx-auto w-full max-w-[460px] px-4 pt-[10vh]"><div className="rounded-[10px] border border-cx-line bg-cx-card p-6">{children}</div></main>
    </div>
  );
}
