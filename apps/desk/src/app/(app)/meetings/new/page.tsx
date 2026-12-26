import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Section, Empty, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import type { MeetingCommittee } from "@/lib/meetings";
import { callMeeting } from "../actions";

export const metadata = { title: "Call a meeting" };
export const dynamic = "force-dynamic";

export default async function NewMeeting({ searchParams }: { searchParams: Promise<{ committee?: string }> }) {
  const ctx = await requireSetUp();
  const sp = await searchParams;
  const { data } = await loose(ctx.db).rpc("meeting_committees", { p_org: ctx.org.id });
  const list = ((data ?? []) as MeetingCommittee[]).filter((c) => c.can_call);
  if (!list.length) return <Section flush><Empty>Only the committee&apos;s chair, its secretary or the office can call a meeting.</Empty></Section>;
  return (
    <Section title="Call a meeting">
      <ActionForm action={callMeeting} className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <div><label htmlFor="committee" className={labelCls}>Committee</label>
          <select id="committee" name="committee" required defaultValue={list.some((c) => String(c.id) === sp.committee) ? sp.committee : ""} className={inputCls}>
            <option value="" disabled>Choose</option>
            {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
        <div><label htmlFor="title" className={labelCls}>Title</label><input id="title" name="title" required maxLength={200} className={inputCls} /></div>
        <div><label htmlFor="held_on" className={labelCls}>Date</label><input id="held_on" name="held_on" type="date" required className={inputCls} /></div>
        <div><label htmlFor="starts_at" className={labelCls}>Time</label><input id="starts_at" name="starts_at" type="time" required className={inputCls} /></div>
        <div><label htmlFor="place" className={labelCls}>Place (or give a link)</label><input id="place" name="place" maxLength={200} className={inputCls} /></div>
        <div><label htmlFor="link" className={labelCls}>Online link</label><input id="link" name="link" type="url" maxLength={500} placeholder="https://" className={inputCls} /></div>
        <div className="sm:col-span-2"><label htmlFor="items" className={labelCls}>Agenda (one item per line, in order)</label><textarea id="items" name="items" required rows={6} className={inputCls} /></div>
        <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Calling">Call meeting</Submit></div>
      </ActionForm>
    </Section>
  );
}
