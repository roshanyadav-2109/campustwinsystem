import Link from "next/link";
import { Section, Status, Empty, btnPrimary, inputCls, labelCls, linkCls } from "@/components/ui";
import { ActionForm, Submit, type ActionResult } from "@/components/action-form";

// "Requests" inbox: Eternity Desk tickets routed to this product (link desk_<product>_requests, 0590). The same file is copied
// into every product. The database decides everything (who may see it, which Desk queues, confidential cases never shown);
// replies go back to the Desk ticket, so the requester sees them on their tracking page and by email.
export type ReqRow = {
  id: number; ref: string; subject: string; status: string; priority: string; type: string | null; team: string | null;
  requester: string; requester_kind: string | null; needs_attention: boolean; created_at: string; last_at: string; due: string | null;
};
export type ReqList = { can: boolean; on?: boolean; unlinked?: boolean; teams?: string[]; rows?: ReqRow[]; has_more?: boolean; counts?: { open: number; attention: number } };
export type ReqTicket = {
  id: number; ref: string; subject: string; description: string | null; status: string; priority: string; type: string | null; team: string | null;
  requester: string; requester_kind: string | null; created_at: string; due: string | null; files: number;
  answers: { label: string; value: unknown }[];
  messages: { id: number; from: "requester" | "agent"; name: string; body: string; at: string; formal: boolean; files: number }[];
};
type Act = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

export const REQ_STATUS: Record<string, string> = {
  open: "Open", in_progress: "In progress", waiting: "Waiting on requester", on_hold: "On hold", resolved: "Resolved", closed: "Closed",
};
const tone = (s: string) => (s === "resolved" || s === "closed" ? "off" : s === "waiting" || s === "on_hold" ? "warn" : "ok") as "ok" | "warn" | "off";
const when = (d: string | null) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
const show = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v));

export function RequestsInbox({ data, view, page, base, productName }: { data: ReqList; view: string; page: number; base: string; productName: string }) {
  if (!data.can) {
    return <Section title="Requests"><p className="px-5 py-4 text-[13.5px] text-cx-muted">Requests from Eternity Desk are answered here by the office. You do not have access to them.</p></Section>;
  }
  if (!data.on && data.unlinked) {
    return (
      <Section title="Requests">
        <p className="px-5 py-4 text-[13.5px] text-cx-muted">
          This campus is not linked to an Eternity Desk organisation yet, so requests cannot reach it. The main admin of the institution links it in Settings, Campus links.
        </p>
      </Section>
    );
  }
  if (!data.on) {
    return (
      <Section title="Requests">
        <p className="px-5 py-4 text-[13.5px] text-cx-muted">
          When your institution also uses Eternity Desk and switches on the link (Settings, Linked products), requests for your office
          appear here, and you answer them without a Desk seat. {productName} works the same without it.
        </p>
      </Section>
    );
  }
  const rows = data.rows ?? [];
  const tabs: [string, string][] = [["open", `Open (${data.counts?.open ?? 0})`], ["attention", `Needs a reply (${data.counts?.attention ?? 0})`], ["done", "Resolved"]];
  return (
    <div className="grid gap-4">
      <nav className="flex flex-wrap gap-1.5" aria-label="Request views">
        {tabs.map(([k, label]) => (
          <Link key={k} href={`${base}?view=${k}`} aria-current={view === k ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-[13px] ${view === k ? "bg-cx-raised font-medium text-cx-text" : "text-cx-muted hover:text-cx-text"}`}>{label}</Link>
        ))}
      </nav>
      <Section flush title="Requests from Eternity Desk"
        desc={(data.teams ?? []).length ? `Desk queues sent here: ${(data.teams ?? []).join(", ")}. Confidential and statutory cases stay in Desk.` : undefined}>
        {(data.teams ?? []).length === 0 ? (
          <Empty>The Desk admin has not chosen which Desk queues come here yet (Eternity Desk, Settings, Linked products).</Empty>
        ) : rows.length === 0 ? (
          <Empty>{view === "done" ? "No resolved requests yet." : "Nothing waiting. New requests appear here."}</Empty>
        ) : (
          <ul className="divide-y divide-cx-line">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-0 max-w-[560px]">
                  <Link href={`${base}/${r.id}`} className={`${linkCls} text-[13.5px]`}>{r.subject}</Link>
                  <p className="mt-0.5 text-[12.5px] text-cx-muted">
                    {r.ref} · {r.requester}{r.requester_kind ? ` (${r.requester_kind})` : ""}{r.type ? ` · ${r.type}` : ""}{r.team ? ` · ${r.team}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <Status tone={r.needs_attention && r.status !== "resolved" && r.status !== "closed" ? "warn" : tone(r.status)}>
                    {r.needs_attention && r.status !== "resolved" && r.status !== "closed" ? "Needs a reply" : REQ_STATUS[r.status] ?? r.status}
                  </Status>
                  <p className="mt-0.5 text-[12px] text-cx-muted">{when(r.last_at)}{r.due ? ` · due ${when(r.due)}` : ""}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {(page > 0 || data.has_more) && (
        <div className="flex gap-3 text-[13px]">
          {page > 0 && <Link className={linkCls} href={`${base}?view=${view}&page=${page - 1}`}>Newer</Link>}
          {data.has_more && <Link className={linkCls} href={`${base}?view=${view}&page=${page + 1}`}>Older</Link>}
        </div>
      )}
    </div>
  );
}

export function RequestView({ t, reply, idem }: { t: ReqTicket; reply: Act; idem: string }) {
  const done = t.status === "resolved" || t.status === "closed";
  return (
    <div className="grid max-w-[860px] gap-4">
      <Section title={t.subject} desc={`${t.ref} · from ${t.requester}${t.requester_kind ? ` (${t.requester_kind})` : ""} · ${when(t.created_at)}`}
        right={<Status tone={tone(t.status)}>{REQ_STATUS[t.status] ?? t.status}</Status>}>
        <div className="grid gap-3 px-5 py-4 text-[13.5px]">
          <p className="text-[12.5px] text-cx-muted">{[t.type, t.team, t.priority !== "normal" ? `${t.priority} priority` : null, t.due ? `due ${when(t.due)}` : null].filter(Boolean).join(" · ")}</p>
          {t.answers.length > 0 && (
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[180px_1fr]">
              {t.answers.map((a, i) => (
                <div key={i} className="contents"><dt className="text-cx-muted">{a.label}</dt><dd className="text-cx-text">{show(a.value) || "-"}</dd></div>
              ))}
            </dl>
          )}
          {t.files > 0 && <p className="text-[12.5px] text-cx-muted">{t.files} attached file{t.files === 1 ? "" : "s"}: open them in Eternity Desk.</p>}
        </div>
      </Section>
      <Section flush title="Conversation" desc="Internal Desk notes are not shown here.">
        <ul className="divide-y divide-cx-line">
          {t.description && (
            <li className="px-5 py-3"><p className="text-[12.5px] text-cx-muted">{t.requester} · {when(t.created_at)}</p><p className="mt-1 whitespace-pre-wrap text-[13.5px] text-cx-text">{t.description}</p></li>
          )}
          {t.messages.map((m) => (
            <li key={m.id} className={`px-5 py-3 ${m.from === "agent" ? "bg-cx-raised/40" : ""}`}>
              <p className="text-[12.5px] text-cx-muted">{m.name}{m.from === "agent" ? " · reply" : ""} · {when(m.at)}{m.files ? ` · ${m.files} file${m.files === 1 ? "" : "s"}` : ""}</p>
              <p className="mt-1 whitespace-pre-wrap text-[13.5px] text-cx-text">{m.body}</p>
            </li>
          ))}
        </ul>
      </Section>
      {t.status !== "closed" && (
        <Section title={done ? "Reopen or add a note to the requester" : "Reply"} desc="The requester sees your reply on their tracking page (and by email once the institution's email sender is on).">
          <ActionForm action={reply} reset className="grid gap-3 px-5 py-4">
            <input type="hidden" name="id" value={t.id} />
            <input type="hidden" name="idem" value={idem} />
            <div>
              <label className={labelCls} htmlFor="req-body">Message</label>
              <textarea id="req-body" name="body" data-req-if="then=" rows={5} maxLength={8000} className={inputCls} />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className={labelCls} htmlFor="req-then">Then</label>
                <select id="req-then" name="then" defaultValue="" className={inputCls}>
                  <option value="">Keep the status ({REQ_STATUS[t.status] ?? t.status})</option>
                  <option value="in_progress">In progress</option>
                  <option value="waiting">Waiting on requester</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>
              <Submit className={btnPrimary} pending="Sending">Send</Submit>
            </div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
