"use client";
import { useState, useTransition } from "react";
import { saveInstitutionDomains, transferMainAdmin } from "@/app/console/csm-actions";
import { inputCls, labelCls, btnPrimary } from "@/components/console/ui";

/** The institution's own email domains: the part after the @ of its addresses. The main admin must be on one of them.
 *  An institution without a domain lists its exact addresses (1162). */
export function DomainsForm({ school, domains }: { school: number; domains: string[] }) {
  const [text, setText] = useState(domains.join("\n"));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="space-y-3 px-5 py-4" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveInstitutionDomains(school, text); setMsg({ ok: r.ok, text: r.ok ? "Saved." : r.error ?? "Could not save." }); }); }}>
      <div>
        <label htmlFor="tm-domains" className={labelCls}>Email domains, or complete addresses for those on Gmail, one on each line <span aria-hidden="true">*</span></label>
        <textarea id="tm-domains" required rows={Math.min(10, Math.max(3, domains.length + 1))} value={text} onChange={(e) => setText(e.target.value)} className={`${inputCls} h-auto py-2`} placeholder={"school.edu.in\nschool@gmail.com"} />
      </div>
      <button className={btnPrimary} disabled={pending}>{pending ? "Saving" : "Save emails"}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</p>}
    </form>
  );
}

// Customer success moves the main admin role (0992). The database refuses an unassigned person, a missing reason
// and an email outside the institution's official domains.
export function TransferMainAdminForm({ account }: { account: string }) {
  const [email, setEmail] = useState(""), [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3 px-5 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await transferMainAdmin(account, email, reason);
          setMsg({ ok: r.ok, text: r.ok ? "Main admin moved. The people concerned have been told." : r.error ?? "Could not move it." });
          if (r.ok) { setEmail(""); setReason(""); }
        });
      }}
    >
      <div>
        <label htmlFor="tm-email" className={labelCls}>New main admin&apos;s email <span aria-hidden="true">*</span></label>
        <input id="tm-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} placeholder="name@institution.edu" />
      </div>
      <div>
        <label htmlFor="tm-reason" className={labelCls}>Reason <span aria-hidden="true">*</span></label>
        <input id="tm-reason" required minLength={5} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
      </div>
      <button className={btnPrimary} disabled={pending}>{pending ? "Working" : "Move the main admin role"}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</p>}
    </form>
  );
}
