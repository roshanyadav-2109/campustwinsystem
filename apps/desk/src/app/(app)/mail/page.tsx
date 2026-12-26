import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, btnGhost, btnQuiet, linkCls, Status, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { decideMail, setSenderVerified } from "./actions";

export const metadata = { title: "Mail to sort" };
export const dynamic = "force-dynamic";
/* eslint-disable @typescript-eslint/no-explicit-any */

const DISP: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "off" }> = {
  delivered: { label: "Added", tone: "ok" }, held: { label: "Held for review", tone: "warn" }, ignored_auto: { label: "Ignored (automatic mail)", tone: "off" },
  blocked: { label: "Blocked", tone: "bad" }, duplicate: { label: "Ignored (repeat)", tone: "off" }, dismissed: { label: "Set aside", tone: "off" },
};
const auth = (m: any) => `SPF ${m.spf}, DKIM ${m.dkim}, DMARC ${m.dmarc}`;

export default async function MailReview() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const [{ data: held }, { data: recent }, { data: ms }, { data: unverified }] = await Promise.all([
    db.from("mail_review").select("id, reason, created_at, mail_message:mail_message_id(id, email, author_name, subject, body, spf, dkim, dmarc, hint_ticket_id, confidential)").eq("status", "pending").order("created_at", { ascending: false }).limit(50),
    db.from("mail_message").select("id, received_at, email, subject, disposition, ticket_id, hold_reason").eq("direction", "in").order("received_at", { ascending: false }).limit(25),
    db.from("mail_settings").select("last_received_at").eq("org_id", ctx.org.id).maybeSingle(),
    db.from("ticket").select("id, ref, subject, requester_email, requester_name").eq("source", "email").eq("requester_verified", false).in("status", ["open", "in_progress", "waiting", "on_hold"]).order("id", { ascending: false }).limit(15),
  ]);
  return (
    <div className="grid gap-4">
      <PageHeader back={{ href: "/tickets", label: "Requests" }} title="Mail to sort" sub={ms?.last_received_at ? `Last mail received ${fmtWhen(ms.last_received_at)}` : "No mail received yet"} />

      <Section title="Waiting for you" desc="Mail that looked unsafe, or came from someone other than the person who asked. Check the sender first." flush>
        {(held ?? []).length === 0 ? <Empty>No mail to sort.</Empty> : (
          <ul className="divide-y divide-cx-line">
            {(held ?? []).map((h: any) => {
              const m = h.mail_message;
              return (
                <li key={h.id} className="grid gap-2 px-5 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-[14px] font-medium text-cx-text">{m?.subject || "(no subject)"}</p>
                    <span className="text-[12.5px] text-cx-muted">{fmtWhen(h.created_at)}</span>
                  </div>
                  <p className="text-[13px] text-cx-text-2">From {m?.author_name ? `${m.author_name} ` : ""}&lt;{m?.email}&gt; <span className="text-cx-muted">({auth(m ?? {})})</span></p>
                  <p className="text-[13px] text-cx-text-2"><span className="font-medium text-cx-text">Why it is here:</span> {h.reason}</p>
                  {m?.body && <p className="line-clamp-3 whitespace-pre-line rounded-md bg-cx-raised px-3 py-2 text-[13px] text-cx-text-2">{String(m.body).slice(0, 600)}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    {ctx.canWork && (
                      <>
                        <ActionForm action={decideMail}><input type="hidden" name="id" value={h.id} /><input type="hidden" name="decision" value="approve" /><Submit className={btnGhost} pending="Adding">{m?.hint_ticket_id ? "Add to the request" : "Open a request"}</Submit></ActionForm>
                        <ActionForm action={decideMail}><input type="hidden" name="id" value={h.id} /><input type="hidden" name="decision" value="block_sender" /><Submit className={btnQuiet}>Block sender</Submit></ActionForm>
                        <ActionForm action={decideMail}><input type="hidden" name="id" value={h.id} /><input type="hidden" name="decision" value="block_domain" /><Submit className={btnQuiet}>Block domain</Submit></ActionForm>
                        <ActionForm action={decideMail}><input type="hidden" name="id" value={h.id} /><input type="hidden" name="decision" value="dismiss" /><Submit className={btnQuiet}>Set aside</Submit></ActionForm>
                      </>
                    )}
                    {m?.hint_ticket_id && <Link href={`/tickets/${m.hint_ticket_id}`} className={`text-[13px] ${linkCls}`}>Open the request it is about</Link>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="People Desk does not know" desc="Their requests came by email. Mark a person as known only after you have checked who they are." flush>
        {(unverified ?? []).length === 0 ? <Empty>Everyone who wrote is known.</Empty> : (
          <Table head={[{ label: "Request" }, { label: "Sender" }, { label: "Roll number or staff ID (optional)" }, { label: "", right: true }]}>
            {(unverified ?? []).map((t: any) => (
              <tr key={t.id}>
                <td className={td}><Link href={`/tickets/${t.id}`} className={linkCls}>{t.ref}</Link> <span className="text-cx-muted">{t.subject}</span></td>
                <td className={td}>{t.requester_name} &lt;{t.requester_email}&gt; <Status tone="warn">Not checked</Status></td>
                <td className={td} colSpan={2}>
                  {ctx.canWork && (
                    <ActionForm action={setSenderVerified} className="flex items-center justify-end gap-2">
                      <input type="hidden" name="email" value={t.requester_email} /><input type="hidden" name="verified" value="1" />
                      <input name="person_ref" maxLength={120} aria-label="Person reference" placeholder="Roll number or staff id" className="w-44 rounded-md border border-cx-line-strong bg-cx-card px-2.5 py-1 text-[13px]" />
                      <Submit className={btnGhost} pending="Saving">Mark as known</Submit>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      <Section title="Recent mail" flush>
        {(recent ?? []).length === 0 ? <Empty>No mail yet.</Empty> : (
          <Table head={[{ label: "Received" }, { label: "From" }, { label: "Subject" }, { label: "Result" }]}>
            {(recent ?? []).map((m: any) => {
              const d = DISP[m.disposition] ?? { label: m.disposition, tone: "off" as const };
              return (
                <tr key={m.id}>
                  <td className={td}>{fmtWhen(m.received_at)}</td><td className={td}>{m.email || "(none)"}</td>
                  <td className={td}>{m.ticket_id ? <Link href={`/tickets/${m.ticket_id}`} className={linkCls}>{m.subject || "(no subject)"}</Link> : m.subject || "(no subject)"}</td>
                  <td className={td}><Status tone={d.tone}>{d.label}</Status></td>
                </tr>
              );
            })}
          </Table>
        )}
      </Section>
    </div>
  );
}
