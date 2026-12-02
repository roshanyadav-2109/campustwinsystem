import { redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { getMyRecord } from "@/lib/my-record";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Status } from "@/components/ui";
import { UploadBox } from "@/components/upload-box";
import { addProof } from "../actions";

export const metadata = { title: "Verification" };

// What a person sees until the alumni office has verified them: their own record, where it stands, and a way to send a document.
export default async function VerificationStatus() {
  const ctx = await requireSetUp();
  const me = await getMyRecord();
  if (!me) redirect("/home");
  if (me.status === "verified" && ctx.memberId) redirect("/profile");
  const accept = "application/pdf,image/jpeg,image/png,image/webp";
  return (
    <div>
      <PageHeader title={me.name} keep sub={me.batch_year ? `Batch of ${me.batch_year}` : undefined} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Where your request stands">
          {me.status === "pending" ? (
            <>
              <p><Status tone="warn">Waiting for the alumni office</Status></p>
              <p className="mt-3 text-[14px] leading-6 text-cx-text-2">The alumni office checks every request against the institution&apos;s records. Until then you can see only this page. Sending a document, such as a degree certificate or your old ID card, helps them confirm you faster.</p>
            </>
          ) : (
            <>
              <p><Status tone="bad">Not approved</Status></p>
              {me.reason && <p className="mt-3 text-[14px] leading-6 text-cx-text-2">Reason given: {me.reason}</p>}
              <p className="mt-3 text-[14px] leading-6 text-cx-text-2">If this is a mistake, send a document below and the alumni office will look again.</p>
            </>
          )}
        </Section>
        <Section title="Send a document" keep desc="PDF or image, up to 10 MB. Only you and the alumni office can open it.">
          <div className="flex flex-wrap gap-2">
            <UploadBox kind="proof" extra="degree" save={addProof} label="Degree or marksheet" accept={accept} />
            <UploadBox kind="proof" extra="id_card" save={addProof} label="Old ID card" accept={accept} />
            <UploadBox kind="proof" extra="other" save={addProof} label="Something else" accept={accept} />
          </div>
          {!!me.proofs.length && (
            <ul className="mt-4 divide-y divide-cx-line text-[13.5px]">
              {me.proofs.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="text-cx-text-2">{p.kind === "degree" ? "Degree or marksheet" : p.kind === "id_card" ? "Old ID card" : "Document"}, {fmtWhen(p.at)}{p.reason ? `: ${p.reason}` : ""}</span>
                  <Status tone={p.status === "accepted" ? "ok" : p.status === "rejected" ? "bad" : "warn"}>{p.status === "accepted" ? "Accepted" : p.status === "rejected" ? "Not accepted" : "Waiting"}</Status>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
