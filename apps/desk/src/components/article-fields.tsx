import { inputCls, labelCls } from "@/components/ui";

type A = { title?: string; body?: string; category_id?: number | null; published?: boolean; audience?: string; slug?: string };

export const AUDIENCE_LABEL: Record<string, string> = { public: "Everyone (public help page)", requesters: "Requesters only (tracker and API)", agents: "Agents only (inside the desk)" };

export function ArticleFields({ v = {}, cats }: { v?: A; cats: { id: number; name: string }[] }) {
  return (
    <div className="space-y-3">
      <div><label htmlFor="title" className={labelCls}>Question or title</label><input id="title" name="title" required maxLength={200} defaultValue={v.title ?? ""} placeholder="How do I download my fee receipt?" className={inputCls} /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="category_id" className={labelCls}>About</label>
          <select id="category_id" name="category_id" defaultValue={v.category_id ?? ""} className={inputCls}>
            <option value="">General</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="audience" className={labelCls}>Who can read it</label>
          <select id="audience" name="audience" defaultValue={v.audience ?? "public"} className={inputCls}>
            {Object.entries(AUDIENCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="body" className={labelCls}>Answer</label>
        <textarea id="body" name="body" required rows={10} maxLength={20000} defaultValue={v.body ?? ""} className={inputCls} />
        <p className="mt-1 text-[12px] text-cx-muted">Plain text. A blank line starts a new paragraph, <span className="font-mono">## </span> makes a heading, <span className="font-mono">- </span> a bullet, and <span className="font-mono">[words](https://address)</span> a link.</p>
      </div>
      {v.slug !== undefined && (
        <div><label htmlFor="slug" className={labelCls}>Web address ending</label><input id="slug" name="slug" maxLength={79} defaultValue={v.slug} pattern="[a-z0-9][a-z0-9\-]*" className={inputCls} /></div>
      )}
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="published" defaultChecked={v.published ?? true} className="h-4 w-4 accent-cx-text" /> Published</label>
    </div>
  );
}
