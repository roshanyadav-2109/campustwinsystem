import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { day } from "@/components/linkd/request-views";
import { CertRequestForm, DownloadButton, WithdrawButton } from "@/components/certificates/cert-request";

type Cert = { id: number; student: string; kind: string; label: string; number: string | null; issued_on: string; has_file: boolean; token: string };
type Req = { id: number; student: string; label: string; copies: number; purpose: string | null; status: string; fee: number | null; fee_paid: boolean | null;
  reply: string | null; created_at: string; decided_at: string | null; ref: string | null };
type Home = { can: boolean; reason?: string; on?: boolean; kind?: "student" | "parent"; edition?: string; writable?: boolean;
  kinds?: { key: string; label: string }[]; students?: { id: number; name: string }[]; requests?: Req[]; certificates?: Cert[] };

const STATUS: Record<string, string> = { requested: "With the office", in_progress: "Being prepared", issued: "Ready", rejected: "Not issued", withdrawn: "Withdrawn" };
const TONE: Record<string, string> = { issued: "text-up", rejected: "text-down", withdrawn: "text-ink-500" };
const inr = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;

// Certificates (0946): ask the office for one, follow the request, download the issued certificate. The office prepares and
// issues them in Eternity Desk; everything the student or parent does stays here.
export default async function CertificatesPage() {
  const denied = await guardTab("/dashboard/certificates");
  if (denied) return denied;
  const { data } = await (await createClient()).rpc("cert_home" as never);
  const d = (data ?? { can: false }) as unknown as Home;
  const many = (d.students ?? []).length > 1;
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Certificates" description="Ask the office for a certificate and download it when it is ready." />
      {!d.can ? <p className="text-[14px] text-ink-500">{d.reason === "parents" ? "Students ask for their own certificates here." : "Only students and parents can ask for certificates here."}</p> : (
        <>
          <Card>
            <CardHeader title="My certificates" />
            {(d.certificates ?? []).length === 0 ? <CardBody><p className="text-[13.5px] text-ink-500">None yet.</p></CardBody> : (
              <ul className="divide-y divide-hair">
                {(d.certificates ?? []).map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-ink-900">{c.label}{many ? `, ${c.student}` : ""}</p>
                      <p className="mt-0.5 text-[12.5px] text-ink-500">{c.number ? `No. ${c.number}, ` : ""}issued {day(c.issued_on)}
                        {" "}<a href={`/verify/${c.token}`} className="text-[#2a5ee0] hover:underline">Check</a></p>
                    </div>
                    {c.has_file ? <DownloadButton id={c.id} /> : <p className="text-[12.5px] text-ink-500">Collect it from the office</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Ask for a certificate" />
            <CardBody>
              {!d.on ? <p className="text-[13.5px] text-ink-500">Your institution has not set up certificate requests yet. Please ask the office.</p>
                : d.writable === false ? <p className="text-[13.5px] text-ink-500">Requests cannot be sent just now. Please try again later.</p>
                : <CertRequestForm kinds={d.kinds ?? []} students={d.students ?? []} parent={d.kind === "parent"} />}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="My requests" />
            {(d.requests ?? []).length === 0 ? <CardBody><p className="text-[13.5px] text-ink-500">No requests yet.</p></CardBody> : (
              <ul className="divide-y divide-hair">
                {(d.requests ?? []).map((r) => (
                  <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[14px] text-ink-900">{r.label}{many ? `, ${r.student}` : ""}{r.copies > 1 ? `, ${r.copies} copies` : ""}</p>
                      <p className="mt-0.5 text-[12.5px] text-ink-500">{r.ref ? `${r.ref}, ` : ""}asked {day(r.created_at)}{r.purpose ? `, for ${r.purpose}` : ""}</p>
                      {r.fee != null && <p className="mt-0.5 text-[12.5px] text-ink-700">Fee {inr(r.fee)}{r.fee_paid ? ", paid" : ", pay it under Fees"}</p>}
                      {r.reply && <p className="mt-0.5 text-[12.5px] text-ink-700">{r.reply}</p>}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <p className={`text-[13px] ${TONE[r.status] ?? "text-ink-700"}`}>{STATUS[r.status] ?? r.status}</p>
                      {r.status === "requested" && <WithdrawButton id={r.id} />}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
