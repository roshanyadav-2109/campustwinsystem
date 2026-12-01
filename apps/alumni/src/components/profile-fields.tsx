import { inputCls, labelCls } from "@/components/ui";

type P = { programme?: string | null; company?: string | null; job_title?: string | null; higher_studies?: string | null; city?: string | null; country?: string | null; phone?: string | null; linkedin_url?: string | null };

// What an alumnus keeps up to date about themselves.
export function ProfileFields({ v = {} }: { v?: P }) {
  const f = (id: keyof P, label: string, extra: { maxLength?: number; type?: string; placeholder?: string } = {}) => (
    <div>
      <label htmlFor={id} className={labelCls}>{label}</label>
      <input id={id} name={id} defaultValue={v[id] ?? ""} className={inputCls} maxLength={extra.maxLength} type={extra.type} placeholder={extra.placeholder} />
    </div>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {f("programme", "Course or class", { maxLength: 120 })}
      {f("company", "Where you work", { maxLength: 120 })}
      {f("job_title", "Your role", { maxLength: 120 })}
      {f("higher_studies", "Higher studies (if any)", { maxLength: 160, placeholder: "MBA, IIM Ahmedabad" })}
      {f("city", "City", { maxLength: 80 })}
      {f("country", "Country", { maxLength: 60 })}
      {f("phone", "Phone", { maxLength: 20, type: "tel" })}
      {f("linkedin_url", "LinkedIn profile link", { placeholder: "https://www.linkedin.com/in/..." })}
    </div>
  );
}

type X = { headline?: string | null; bio?: string | null; industry?: string | null; work_mode?: string | null; skills?: string[] | null; campus?: string | null; batch_label?: string | null; links?: Record<string, string> | null };

// The richer profile (package B): headline, about, industry, skills, links.
export function ProfileExtra({ v = {} }: { v?: X }) {
  const l = v.links ?? {};
  const f = (id: string, label: string, val: string | null | undefined, max = 120, ph?: string) => (
    <div>
      <label htmlFor={id} className={labelCls}>{label}</label>
      <input id={id} name={id} defaultValue={val ?? ""} className={inputCls} maxLength={max} placeholder={ph} />
    </div>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">{f("headline", "Headline", v.headline, 160, "Product manager at a health start-up")}</div>
      <div className="sm:col-span-2">
        <label htmlFor="bio" className={labelCls}>About you</label>
        <textarea id="bio" name="bio" rows={4} maxLength={1500} defaultValue={v.bio ?? ""} className={inputCls} />
      </div>
      {f("industry", "Industry", v.industry, 80)}
      <div>
        <label htmlFor="work_mode" className={labelCls}>Work mode</label>
        <select id="work_mode" name="work_mode" defaultValue={v.work_mode ?? ""} className={inputCls}>
          <option value="">Not shared</option><option value="onsite">On site</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option>
        </select>
      </div>
      <div className="sm:col-span-2">{f("skills", "Skills (comma separated, up to 20)", (v.skills ?? []).join(", "), 600, "Accounting, Tally, Excel")}</div>
      {f("campus", "Campus", v.campus, 80)}
      {f("batch_label", "Batch name (if your institution uses one)", v.batch_label, 60)}
      {f("link_github", "GitHub link", l.github, 200, "https://github.com/...")}
      {f("link_twitter", "X (Twitter) link", l.twitter, 200, "https://x.com/...")}
      {f("link_instagram", "Instagram link", l.instagram, 200, "https://instagram.com/...")}
      {f("link_website", "Website", l.website, 200, "https://")}
    </div>
  );
}
