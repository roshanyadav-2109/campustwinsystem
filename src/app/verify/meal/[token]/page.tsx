import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/config";
import { MessCoupons, type CouponView } from "@/components/mess/coupons";

// A student's meal coupons opened from the share link the mess office made (no sign-in). Today's coupons show their QR from
// 12 AM; later days say when they open. The database refuses stopped and expired links.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Meal coupons", robots: { index: false, follow: false } };

type Shared = CouponView & { student: string | null; admission_no: string | null; school: string; expires_at: string };

export default async function SharedCouponsPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data } = /^[a-f0-9]{48}$/.test(token) ? await anon.rpc("mess_coupons_by_token" as never, { p_token: token } as never) : { data: null };
  const p = data as Shared | null;
  if (!p || !p.student) {
    return (
      <main className="mx-auto max-w-lg px-6 py-16">
        <p className="text-[12px] font-medium text-ink-500">CampusTwin meal coupons</p>
        <h1 className="mt-2 text-[22px] font-semibold text-ink-900">This link doesn&apos;t work</h1>
        <p className="mt-1 text-[14px] text-ink-700">It may have expired or been stopped by the mess office. Ask them for a new link.</p>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <p className="text-[12px] font-medium text-ink-500">{p.school} · {p.mess}</p>
      <h1 className="mt-1 text-[22px] font-semibold text-ink-900">{p.student}</h1>
      <p className="mb-4 text-[13px] text-ink-700">{p.admission_no}. Show today&apos;s QR at the mess counter. Do not share this page.</p>
      {p.coupons?.length || p.closures?.length ? <MessCoupons v={{ ...p, self: true }} /> : <p className="text-[14px] text-ink-700">No coupons yet. Your mess office makes them.</p>}
      <p className="mt-4 text-[12px] text-muted">This link works until {new Date(p.expires_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}.</p>
    </main>
  );
}
