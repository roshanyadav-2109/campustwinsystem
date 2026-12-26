import Link from "next/link";
import { requireWorker } from "@/lib/context";
import { loose } from "@/lib/loose";
import { storageReady } from "@/lib/r2";
import type { Field } from "@/lib/forms";
import { PageHeader, Section, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { FormRender } from "@/components/form-render";
import { AttachmentPicker } from "@/components/attachment-picker";
import { Remember } from "@/components/queue-tools";
import { logRequest, presignAgent } from "../actions";

export const metadata = { title: "Log a request" };

// An agent logging a request on someone's behalf (walk-in, phone, a letter): pick the kind, then the form for it.
export default async function NewTicket({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const ctx = await requireWorker();
  const typeId = Number((await searchParams).type) || null;
  const db = loose(ctx.db);
  const { data: types } = await db.from("ticket_type").select("id, name, kind, description, audience, form_id, confidential").eq("org_id", ctx.org.id).eq("active", true).order("sort").order("name");
  const list = (types ?? []) as { id: number; name: string; kind: string; description: string | null; audience: string; form_id: number | null; confidential: boolean }[];
  const ty = typeId ? list.find((t) => t.id === typeId) : undefined;
  // campuses this help desk serves (0893); a pick list when there are two or more
  const { data: cc } = await db.rpc("campus_choices", { p_org: ctx.org.id });
  const campuses = ((cc ?? []) as { id: number; name: string }[]);
  let fields: Field[] = [];
  if (ty?.form_id) {
    const { data } = await db.from("form_field").select("key, label, kind, required, options, show_if, help").eq("form_id", ty.form_id).eq("active", true).order("sort");
    fields = (data ?? []) as Field[];
  }

  if (list.length && !ty) {
    const groups: [string, string][] = [["student", "Students"], ["parent", "Parents"], ["staff", "Staff"], ["anyone", "Anyone"]];
    return (
      <div>
        <PageHeader back={{ href: "/tickets", label: "Requests" }} title="Log a request" sub="What is it about?" />
        <div className="space-y-4">
          {groups.map(([a, label]) => { const g = list.filter((t) => t.audience === a); return g.length ? (
            <Section key={a} title={label} flush>
              <ul className="divide-y divide-cx-line">{g.map((t) => <li key={t.id}><Link href={`/tickets/new?type=${t.id}`} className="block px-5 py-3 hover:bg-cx-raised"><span className="text-[14px] font-medium text-cx-text">{t.name}</span>{t.description && <span className="block text-[13px] text-cx-muted">{t.description}</span>}</Link></li>)}</ul>
            </Section>) : null; })}
          <p className="text-[13px] text-cx-muted"><Link href="/tickets/new?type=0" className={linkCls}>Something else, no form</Link></p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={ty ? ty.name : "Log a request"} back={{ href: "/tickets", label: "Requests" }} />
      <ActionForm action={logRequest} className="max-w-[720px] space-y-3 rounded-[10px] border border-cx-line bg-cx-card p-5">
        {ty && <input type="hidden" name="type_id" value={ty.id} />}
        <Remember store="desk-log-request" fields={["channel", "assign_me", "campus_ref"]} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="requester_name" className={labelCls}>Who it is from</label><input id="requester_name" name="requester_name" required maxLength={150} className={inputCls} /></div>
          <div><label htmlFor="requester_kind" className={labelCls}>They are a</label><select id="requester_kind" name="requester_kind" defaultValue="" className={inputCls}><option value="">Not known</option><option value="student">Student</option><option value="parent">Parent</option><option value="staff">Staff member</option><option value="other">Someone else</option></select></div>
          <div><label htmlFor="requester_email" className={labelCls}>Email (optional)</label><input id="requester_email" name="requester_email" type="email" className={inputCls} /></div>
          <div><label htmlFor="requester_phone" className={labelCls}>Phone (optional)</label><input id="requester_phone" name="requester_phone" maxLength={20} className={inputCls} /></div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {!ty && <div><label htmlFor="kind" className={labelCls}>Kind</label><select id="kind" name="kind" defaultValue="request" className={inputCls}><option value="request">Request</option><option value="complaint">Complaint</option><option value="grievance">Grievance</option><option value="incident">Incident</option></select></div>}
          <div><label htmlFor="priority" className={labelCls}>Priority</label><select id="priority" name="priority" defaultValue="normal" className={inputCls}><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></div>
          <div><label htmlFor="channel" className={labelCls}>Came in by</label><select id="channel" name="channel" defaultValue="Walk-in" className={inputCls}><option>Walk-in</option><option>Phone</option><option>Letter</option><option>Other</option></select></div>
          {campuses.length >= 2 ? (
            <div><label htmlFor="campus_id" className={labelCls}>Campus (optional)</label>
              <select id="campus_id" name="campus_id" defaultValue="" className={inputCls}><option value="">Not set</option>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          ) : (
            <div><label htmlFor="campus_ref" className={labelCls}>Campus (optional)</label><input id="campus_ref" name="campus_ref" maxLength={100} className={inputCls} /></div>
          )}
        </div>
        <div><label htmlFor="subject" className={labelCls}>In a few words</label><input id="subject" name="subject" required maxLength={200} className={inputCls} /></div>
        {ty && <FormRender fields={fields} />}
        <div><label htmlFor="description" className={labelCls}>What they said</label><textarea id="description" name="description" required rows={5} maxLength={8000} className={inputCls} /></div>
        {storageReady() && <AttachmentPicker presign={presignAgent} media />}
        <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="assign_me" className="accent-cx-text" /> Assign to me</label>
        <Submit className={btnPrimary} pending="Logging">Log request</Submit>
      </ActionForm>
    </div>
  );
}
