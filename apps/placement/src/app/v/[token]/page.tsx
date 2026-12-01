import { serviceClient } from "@/lib/service";
import { clientIp, failed, lockedFor } from "@/lib/throttle";
import { fmtDate } from "@/lib/format";

export const metadata = { title: "Offer check", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type V = { found: boolean; name?: string; institution?: string; company?: string; role?: string; kind?: string; offered_on?: string; valid?: boolean; state?: string };

// Public offer check (package D). Anyone with the link sees only: student name, institution, company, role, offer date and whether
// the offer stands. No CTC, no contact details. Unknown links count against the visitor's address (guessing is throttled).
export default async function VerifyOffer({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = await clientIp();
  const key = `plc-verify:${ip}`;
  let v: V = { found: false };
  let locked = false;
  if (await lockedFor(key)) locked = true;
  else if (/^[A-Za-z0-9_-]{16,40}$/.test(token)) {
    const { data } = await serviceClient("plc").rpc("verify_offer_public", { p_token: token });
    v = (data as V | null) ?? { found: false };
  }
  if (!locked && !v.found) await failed(key, 10);

  return (
    <main className="mx-auto max-w-[560px] px-4 py-12">
      <h1 className="text-[22px] font-semibold text-cx-text">Offer check</h1>
      <div className="mt-4 rounded-[10px] border border-cx-line bg-cx-card p-6">
        {locked ? (
          <p className="text-[14px] text-cx-text-2">Too many checks from your network. Please try again later.</p>
        ) : v.found ? (
          <>
            <p className={`text-[16px] font-semibold ${v.valid ? "text-cx-ok" : "text-cx-bad"}`}>{v.valid ? "This offer is valid" : v.state === "expired" ? "This offer has expired" : "This offer is no longer valid"}</p>
            <dl className="mt-4 grid grid-cols-[140px_1fr] gap-y-2 text-[14px]">
              <dt className="text-cx-muted">Student</dt><dd className="text-cx-text">{v.name}</dd>
              <dt className="text-cx-muted">Institution</dt><dd className="text-cx-text">{v.institution}</dd>
              <dt className="text-cx-muted">Company</dt><dd className="text-cx-text">{v.company}</dd>
              <dt className="text-cx-muted">Role</dt><dd className="text-cx-text">{v.role}{v.kind === "ppo" ? " (pre-placement offer)" : v.kind === "internship" ? " (internship)" : ""}</dd>
              <dt className="text-cx-muted">Offered on</dt><dd className="text-cx-text">{fmtDate(v.offered_on)}</dd>
            </dl>
          </>
        ) : (
          <p className="text-[14px] text-cx-text-2">We could not find an offer for this link. Check that you copied the whole link.</p>
        )}
      </div>
      <p className="mt-4 text-[12.5px] text-cx-muted">Checked against the placement office&apos;s records on Eternity Placement. Salary and contact details are never shown here.</p>
    </main>
  );
}
