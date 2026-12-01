import { serviceClient } from "@/lib/service";
import { clientIp, failed, lockedFor } from "@/lib/throttle";
import { fmtDate } from "@/lib/format";
import { TRAINING_KIND } from "@/lib/tests";

export const metadata = { title: "Certificate check", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type V = { student: string; training: string; kind: string; institution: string; issued_at: string; valid: boolean; revoked_reason: string | null } | null;

// Public training-certificate check (package E). Anyone with the link sees only: name, training, institution, date and whether the
// certificate stands. Unknown links count against the visitor's address (guessing is throttled).
export default async function VerifyCertificate({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const key = `plc-cert:${await clientIp()}`;
  let v: V = null;
  const locked = (await lockedFor(key)) > 0;
  if (!locked && /^[0-9a-f]{32}$/.test(token)) {
    const { data } = await serviceClient("plc").rpc("training_certificate_verify", { p_token: token });
    v = (data as V) ?? null;
  }
  if (!locked && !v) await failed(key, 10);
  return (
    <main className="mx-auto max-w-[560px] px-4 py-12">
      <h1 className="text-[22px] font-semibold text-cx-text">Certificate check</h1>
      <div className="mt-4 rounded-[10px] border border-cx-line bg-cx-card p-6">
        {locked ? <p className="text-[14px] text-cx-text-2">Too many checks from your network. Please try again later.</p>
          : v ? (
            <>
              <p className={`text-[16px] font-semibold ${v.valid ? "text-cx-ok" : "text-cx-bad"}`}>{v.valid ? "This certificate is valid" : "This certificate has been revoked"}</p>
              <dl className="mt-4 grid grid-cols-[140px_1fr] gap-y-2 text-[14px]">
                <dt className="text-cx-muted">Name</dt><dd className="text-cx-text">{v.student}</dd>
                <dt className="text-cx-muted">Training</dt><dd className="text-cx-text">{v.training} ({TRAINING_KIND[v.kind] ?? v.kind})</dd>
                <dt className="text-cx-muted">Institution</dt><dd className="text-cx-text">{v.institution}</dd>
                <dt className="text-cx-muted">Issued</dt><dd className="text-cx-text">{fmtDate(v.issued_at.slice(0, 10))}</dd>
              </dl>
            </>
          ) : <p className="text-[14px] text-cx-text-2">No certificate matches this link.</p>}
      </div>
      <p className="mt-4 text-[12.5px] text-cx-muted">Checked with Eternity Placement. Only the details above are shown.</p>
    </main>
  );
}
