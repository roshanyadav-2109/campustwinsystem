import { redirect } from "next/navigation";
import { requireWorker } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PRIORITY_LABEL } from "@/lib/format";
import { Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createFile } from "../actions";

export const metadata = { title: "New file" };
export const dynamic = "force-dynamic";

export default async function NewFile({ searchParams }: { searchParams: Promise<{ ticket?: string }> }) {
  const ctx = await requireWorker();
  const sp = await searchParams;
  const l = loose(ctx.db);
  const ticketId = /^\d+$/.test(sp.ticket ?? "") ? Number(sp.ticket) : null;
  const [{ data: cats }, linked] = await Promise.all([
    l.from("eo_file").select("category").eq("org_id", ctx.org.id).not("category", "is", null).order("created_at", { ascending: false }).limit(200),
    ticketId ? l.from("ticket").select("id, ref, subject").eq("org_id", ctx.org.id).eq("id", ticketId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (ticketId && !linked.data) redirect("/files/new");
  const categories = [...new Set(((cats ?? []) as { category: string }[]).map((c) => c.category))].slice(0, 30);
  return (
    <Section title="New file" desc="You hold the file until you send it on. The file number is given when you save.">
      <ActionForm action={createFile} className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><label htmlFor="subject" className={labelCls}>Subject</label><input id="subject" name="subject" required minLength={3} maxLength={250} className={inputCls} /></div>
        <div><label htmlFor="category" className={labelCls}>Category</label><input id="category" name="category" list="cats" maxLength={80} className={inputCls} /><datalist id="cats">{categories.map((c) => <option key={c} value={c} />)}</datalist></div>
        <div><label htmlFor="priority" className={labelCls}>Priority</label>
          <select id="priority" name="priority" defaultValue="normal" className={inputCls}>{["low", "normal", "high", "urgent"].map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></div>
        <div className="sm:col-span-2">
          {linked.data ? (
            <>
              <input type="hidden" name="ticket" value={ticketId ?? ""} />
              <p className="text-[13.5px] text-cx-text-2">Linked request: {(linked.data as { ref: string; subject: string }).ref}, {(linked.data as { subject: string }).subject}</p>
            </>
          ) : (
            <><label htmlFor="request_ref" className={labelCls}>Linked request (reference number, optional)</label><input id="request_ref" name="request_ref" maxLength={40} className={inputCls} /></>
          )}
        </div>
        <label className="flex items-start gap-2 text-[13.5px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="confidential" className="mt-1 accent-cx-text" /> Confidential. Only the people the file passes through, and desk admins, can open it.</label>
        <div className="sm:col-span-2"><label htmlFor="note" className={labelCls}>First noting (optional)</label><textarea id="note" name="note" rows={4} maxLength={4000} className={inputCls} /></div>
        <div><label htmlFor="link_title" className={labelCls}>Correspondence title (optional)</label><input id="link_title" name="link_title" maxLength={200} className={inputCls} /></div>
        <div><label htmlFor="link_url" className={labelCls}>Correspondence link (optional)</label><input id="link_url" name="link_url" type="url" maxLength={1000} placeholder="https://" className={inputCls} /></div>
        <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Creating">Create file</Submit></div>
      </ActionForm>
    </Section>
  );
}
