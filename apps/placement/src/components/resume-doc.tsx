import type { Entry, ResumeView } from "@/lib/resume";

// A built resume as a printable page. Education comes from the verified record (never from the resume data).
// Three templates: classic (one column), modern (side column for skills and links), compact (tighter).
// Everything is plain text rendered by React (escaped); links are https only (checked by the database too).

const when = (e: Entry) => [e.from, e.to].filter(Boolean).join(" – ");
const pct = (v: number | null) => (v === null || v === undefined ? null : `${Number(v).toFixed(2).replace(/\.00$/, "")}%`);

function H({ children, t }: { children: React.ReactNode; t: ResumeView["template"] }) {
  return (
    <h2 className={t === "classic" ? "mt-5 border-b border-neutral-400 pb-0.5 font-serif text-[15px] font-semibold uppercase tracking-wide text-neutral-900"
      : t === "modern" ? "mt-5 text-[13px] font-semibold uppercase tracking-wider text-neutral-700"
      : "mt-3 border-b border-neutral-300 text-[13px] font-semibold text-neutral-900"}>{children}</h2>
  );
}

function Items({ list, t, kind }: { list?: Entry[]; t: ResumeView["template"]; kind: "projects" | "experience" | "certifications" }) {
  if (!list?.length) return null;
  return (
    <ul className={t === "compact" ? "mt-1 space-y-1" : "mt-2 space-y-2.5"}>
      {list.map((e, i) => {
        const head = kind === "experience" ? [e.role, e.organisation].filter(Boolean).join(", ") : kind === "certifications" ? [e.name, e.issuer].filter(Boolean).join(", ") : [e.title, e.role].filter(Boolean).join(" — ");
        const right = kind === "certifications" ? e.year : when(e);
        const link = e.link;
        return (
          <li key={i}>
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-semibold text-neutral-900">{head}</p>
              {right && <p className="shrink-0 text-[12px] text-neutral-600">{right}</p>}
            </div>
            {e.description && <p className="mt-0.5 whitespace-pre-line text-neutral-800">{e.description}</p>}
            {link && /^https:\/\//.test(link) && <p className="text-[12px] text-neutral-600">{link}</p>}
          </li>
        );
      })}
    </ul>
  );
}

export function ResumeDoc({ r, photoUrl }: { r: ResumeView; photoUrl?: string | null }) {
  const t = r.template;
  const d = r.data ?? {};
  const s = r.student;
  const e = r.education;
  const contact = [s.email, s.phone].filter(Boolean).join("  ·  ");
  const links = [s.linkedin, s.github, s.portfolio, ...(d.links ?? []).map((l) => l.url)].filter((x): x is string => !!x && /^https:\/\//.test(x));
  const marks = [
    e.cgpa !== null && e.cgpa !== undefined ? `CGPA ${Number(e.cgpa).toFixed(2)}` : null,
    e.ug_pct !== null ? `Graduation ${pct(e.ug_pct)}` : null,
    e.diploma_pct !== null ? `Diploma ${pct(e.diploma_pct)}` : null,
    e.twelfth_pct !== null ? `Class 12 ${pct(e.twelfth_pct)}` : null,
    e.tenth_pct !== null ? `Class 10 ${pct(e.tenth_pct)}` : null,
  ].filter(Boolean);

  const education = (
    <>
      <H t={t}>Education</H>
      <div className={t === "compact" ? "mt-1" : "mt-2"}>
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-semibold text-neutral-900">{[s.programme, s.branch].filter(Boolean).join(", ") || "Programme"}</p>
          {s.batch_year && <p className="shrink-0 text-[12px] text-neutral-600">Batch of {s.batch_year}</p>}
        </div>
        {marks.length > 0 && <p className="text-neutral-800">{marks.join("  ·  ")}</p>}
        {e.terms.length > 0 && <p className="text-[12px] text-neutral-600">SGPA by term: {e.terms.map((x) => `${x.label || `T${x.term}`} ${x.sgpa ?? "–"}`).join(", ")}</p>}
        {e.verified_via && <p className="text-[11px] text-neutral-500">Marks verified by the institution</p>}
      </div>
    </>
  );
  const skills = d.skills?.length ? (<><H t={t}>Skills</H><p className={t === "compact" ? "mt-1" : "mt-2"}>{d.skills.join(", ")}</p></>) : null;
  const simple = (title: string, list?: string[]) => list?.length ? (<><H t={t}>{title}</H><ul className="mt-1.5 list-disc space-y-0.5 pl-5">{list.map((x, i) => <li key={i}>{x}</li>)}</ul></>) : null;

  const header = (
    <header className={t === "classic" ? "text-center" : "flex items-start justify-between gap-4"}>
      <div>
        <h1 className={t === "classic" ? "font-serif text-[26px] font-semibold text-neutral-900" : "text-[24px] font-semibold text-neutral-900"}>{s.name}</h1>
        {s.headline && <p className="text-[13.5px] text-neutral-700">{s.headline}</p>}
        {contact && <p className="mt-1 text-[12.5px] text-neutral-700">{contact}</p>}
        {t !== "modern" && links.length > 0 && <p className="text-[12px] text-neutral-600">{links.join("  ·  ")}</p>}
      </div>
      {photoUrl && r.show_photo && t !== "classic" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl} alt="" className="h-24 w-20 shrink-0 rounded object-cover" />
      )}
    </header>
  );

  const main = (
    <>
      {d.summary && (<><H t={t}>Summary</H><p className="mt-1.5 whitespace-pre-line">{d.summary}</p></>)}
      {education}
      {d.experience?.length ? (<><H t={t}>Experience</H><Items list={d.experience} t={t} kind="experience" /></>) : null}
      {d.projects?.length ? (<><H t={t}>Projects</H><Items list={d.projects} t={t} kind="projects" /></>) : null}
      {t !== "modern" && skills}
      {d.certifications?.length ? (<><H t={t}>Certifications</H><Items list={d.certifications} t={t} kind="certifications" /></>) : null}
      {simple("Achievements", d.achievements)}
      {simple("Activities", d.activities)}
    </>
  );

  return (
    <article id="resume-print" className={`mx-auto w-full max-w-[800px] bg-white text-neutral-800 ${t === "compact" ? "p-7 text-[12.5px] leading-5" : "p-9 text-[13px] leading-6"}`}>
      {header}
      {t === "modern" ? (
        <div className="mt-2 grid gap-6 sm:grid-cols-[1fr_190px]">
          <div>{main}</div>
          <aside>
            {skills}
            {links.length > 0 && (<><H t={t}>Links</H><ul className="mt-1.5 space-y-1 break-all text-[12px]">{links.map((l) => <li key={l}>{l}</li>)}</ul></>)}
          </aside>
        </div>
      ) : main}
    </article>
  );
}

// Print styles: only the resume is printed (the app frame is hidden), on A4 with small margins.
export function ResumePrintStyles() {
  return (
    <style>{`@media print {
      @page { size: A4; margin: 10mm; }
      body * { visibility: hidden !important; }
      #resume-print, #resume-print * { visibility: visible !important; }
      #resume-print { position: absolute; left: 0; top: 0; width: 100%; max-width: none; padding: 0; }
    }`}</style>
  );
}
