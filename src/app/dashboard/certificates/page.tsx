import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { Btn, PageHead } from "@/ui/parts";
import { Icon, Sign } from "@/ui/kit";
import { Facts, None, PanelButton, Records } from "@/components/student/record-list";
import { day } from "@/components/linkd/request-views";
import { NoDues, type MyNoDues } from "@/components/certificates/no-dues";
import { getSession } from "@/lib/session";
import { CertRequestForm, DownloadButton, WithdrawButton } from "@/components/certificates/cert-request";
import { StudentName } from "@/ui/student-name";

type Cert = { id: number; student: string; student_id?: number; kind: string; label: string; number: string | null; issued_on: string; has_file: boolean; token: string };
type Req = { id: number; student: string; student_id?: number; label: string; copies: number; purpose: string | null; status: string; fee: number | null; fee_paid: boolean | null;
  reply: string | null; created_at: string; decided_at: string | null; ref: string | null };
type Home = { can: boolean; reason?: string; on?: boolean; kind?: "student" | "parent"; edition?: string; writable?: boolean;
  kinds?: { key: string; label: string }[]; students?: { id: number; name: string }[]; requests?: Req[]; certificates?: Cert[] };

const STATUS: Record<string, string> = { requested: "With the office", in_progress: "Being prepared", issued: "Ready", rejected: "Not issued", withdrawn: "Withdrawn" };
const inr = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;

// Certificates (0946): ask the office for one, follow the request, download the issued certificate. The office prepares and
// issues them in Eternity Desk; everything the student or parent does stays here.
export default async function CertificatesPage({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const denied = await guardTab("/dashboard/certificates");
  if (denied) return denied;
  const asking = (await searchParams).add === "1"; // "Ask for a certificate" in the top search
  const session = await getSession();
  const college = session?.role === "student" && session.school.higherEd; // no dues at any time (1110)
  const supabase = await createClient();
  const [{ data }, { data: dues }] = await Promise.all([supabase.rpc("cert_home" as never), college ? supabase.rpc("my_no_dues" as never) : Promise.resolve({ data: null })]);
  const d = (data ?? { can: false }) as unknown as Home;
  const many = (d.students ?? []).length > 1;
  if (!d.can) {
    return <div><PageHead title="Certificates" /><None>{d.reason === "parents" ? "Students ask for their own certificates here." : "Only students and parents can ask for certificates here."}</None></div>;
  }
  const certs = d.certificates ?? [], reqs = d.requests ?? [];
  const open = !!d.on && d.writable !== false;
  const child = many ? [{ label: "Child", width: "16%" }] : [];
  const mark = (s: string) => {
    const w = STATUS[s] ?? s;
    return s === "issued" ? <span className="kc-word"><Sign kind="ok" size={18} />{w}</span> : s === "rejected" ? <span className="kc-word"><Sign kind="no" size={18} />{w}</span> : w;
  };
  const due = (r: Req) => r.fee != null && !r.fee_paid && r.status !== "withdrawn" && r.status !== "rejected";
  return (
    <div>
      <PageHead title="Certificates">
        {open && <PanelButton label="Ask for a certificate" icon="plus" startOpen={asking}><CertRequestForm kinds={d.kinds ?? []} students={d.students ?? []} parent={d.kind === "parent"} /></PanelButton>}
      </PageHead>
      {!open && <div className="mb-6"><None>{!d.on ? "Your institution does not take certificate requests here yet. Please ask the office." : "Requests cannot be sent just now. Please try again later."}</None></div>}
      <div className="space-y-9">
        <Records art="no-certificates" label="My certificates" title="My certificates" none="No certificates yet."
          columns={[{ label: "Certificate" }, ...child, { label: "Number", width: "20%" }, { label: "Issued", width: "16%" }, { label: "File", width: "18%" }]}
          rows={certs.map((c) => ({
            id: c.id, name: c.label, cells: [c.label, ...(many ? [<StudentName key="s" id={c.student_id} name={c.student} />] : []), c.number ?? "", day(c.issued_on), c.has_file ? <DownloadButton key="d" id={c.id} /> : "Collect it from the office"],
            body: <Facts facts={[["Student", many && <StudentName key="s" id={c.student_id} name={c.student} />], ["Number", c.number], ["Issued", day(c.issued_on)], ["File", !c.has_file && "Collect it from the office"], ["Check", <a key="v" href={`/verify/${c.token}`} className="underline underline-offset-3">See that it is genuine</a>]]} />,
            foot: c.has_file ? <DownloadButton id={c.id} main /> : undefined,
          }))} />
        <Records art="no-requests" label="My requests" title="My requests" none="No requests yet."
          columns={[{ label: "Certificate" }, ...child, { label: "Asked", width: "20%" }, { label: "Fee", width: "16%" }, { label: "Status", width: "18%" }]}
          rows={reqs.map((r) => ({
            id: r.id, name: r.label,
            cells: [r.label, ...(many ? [<StudentName key="n" id={r.student_id} name={r.student} />] : []), day(r.created_at), r.fee == null ? "" : due(r) ? <span key="f" className="kc-word"><Icon name="warning-circle" size={18} />{inr(r.fee)} to pay</span> : inr(r.fee), <span key="s">{mark(r.status)}</span>],
            body: <Facts facts={[["Status", mark(r.status)], ["Student", many && <StudentName key="n" id={r.student_id} name={r.student} />], ["Number", r.ref], ["Copies", r.copies], ["For", r.purpose], ["Asked", day(r.created_at)], ["Decided", day(r.decided_at)], ["Fee", r.fee != null && `${inr(r.fee)}${r.fee_paid ? ", paid" : ""}`], ["Office reply", r.reply]]} />,
            foot: r.status === "requested" || due(r) ? (
              <div className="flex flex-wrap gap-2">
                {due(r) && <Btn kind="primary" href="/dashboard/fees">Pay in Fees</Btn>}
                {r.status === "requested" && <WithdrawButton id={r.id} />}
              </div>
            ) : undefined,
          }))} />
        {college && <NoDues list={(dues ?? []) as unknown as MyNoDues[]} />}
      </div>
    </div>
  );
}
