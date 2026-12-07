import { requireOwnerOrAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { agentMap } from "@/lib/agents";
import { Section, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { savePost, saveFileSetting } from "../actions";

export const metadata = { title: "File posts and settings" };
export const dynamic = "force-dynamic";

type Post = { id: number; name: string; holder: string | null; active: boolean };

export default async function FileSettings() {
  const ctx = await requireOwnerOrAdmin();
  const l = loose(ctx.db);
  const [{ data: set }, { data: posts }, agents] = await Promise.all([
    l.from("eo_setting").select("file_prefix, sla_days").eq("org_id", ctx.org.id).maybeSingle(),
    l.from("eo_position").select("id, name, holder, active").eq("org_id", ctx.org.id).order("name"),
    agentMap(ctx.db, ctx.org.id),
  ]);
  const s = (set ?? { file_prefix: "FILE", sla_days: 7 }) as { file_prefix: string; sla_days: number };
  const list = (posts ?? []) as Post[];
  const who = (cur: string | null) => (
    <select name="holder" defaultValue={cur ?? ""} aria-label="Held by" className={inputCls}>
      <option value="">Vacant</option>{agents.list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
  );
  return (
    <div className="space-y-4">
      <Section title="File numbers and time limit" desc="Files are numbered PREFIX/YEAR/0001, starting again each year.">
        <ActionForm action={saveFileSetting} className="grid max-w-2xl gap-3 sm:grid-cols-3">
          <div><label htmlFor="prefix" className={labelCls}>Prefix</label><input id="prefix" name="prefix" required defaultValue={s.file_prefix} maxLength={12} pattern="[A-Za-z0-9/\-]{1,12}" className={inputCls} /></div>
          <div><label htmlFor="days" className={labelCls}>Overdue after (days with one person)</label><input id="days" name="days" type="number" min={1} max={365} required defaultValue={s.sla_days} className={inputCls} /></div>
          <div className="self-end"><Submit className={btnPrimary}>Save</Submit></div>
        </ActionForm>
      </Section>
      <Section title="Posts" desc="A file can be sent to a post such as Registrar. It goes to the person holding the post. When the holder changes, the open files with the old holder in this post move to the new holder.">
        <div className="space-y-3">
          {list.map((p) => (
            <ActionForm key={p.id} action={savePost} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
              <input type="hidden" name="id" value={p.id} />
              <div><label htmlFor={`n${p.id}`} className={labelCls}>Post</label><input id={`n${p.id}`} name="name" required defaultValue={p.name} maxLength={100} className={inputCls} /></div>
              <div><label className={labelCls}>Held by</label>{who(p.holder)}</div>
              <label className="flex items-center gap-2 pb-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="active" defaultChecked={p.active} className="accent-cx-text" /> In use</label>
              <Submit className={btnGhost}>Save</Submit>
            </ActionForm>
          ))}
          <ActionForm action={savePost} className="grid gap-3 border-t border-cx-line pt-4 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
            <input type="hidden" name="active" value="on" />
            <div><label htmlFor="newpost" className={labelCls}>New post</label><input id="newpost" name="name" required maxLength={100} placeholder="Registrar" className={inputCls} /></div>
            <div><label className={labelCls}>Held by</label>{who(null)}</div>
            <span />
            <Submit className={btnPrimary}>Add post</Submit>
          </ActionForm>
        </div>
      </Section>
    </div>
  );
}
