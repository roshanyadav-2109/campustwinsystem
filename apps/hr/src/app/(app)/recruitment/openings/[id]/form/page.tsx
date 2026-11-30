import Link from "next/link";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { requireEditor } from "@/lib/editor";
import { loose } from "@/lib/loose";
import { qrSvg } from "@/lib/qr";
import { applyLink, embedSnippet, shortLink, type DraftQuestion, type Mode, type PublicForm } from "@/lib/apply-form";
import { PageHeader, Section, Status, inputCls, btnGhost } from "@/components/ui";
import { ApplyForm } from "@/app/careers/[sub]/[id]/apply-form";
import { FormBuilder } from "./builder";
import { CopyBox } from "./copy-box";

export const metadata = { title: "Application form" };
const SOURCES = ["naukri", "linkedin", "whatsapp", "referral", "newspaper", "noticeboard", "facebook", "email"];

export default async function FormPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await requireEditor();
  const db = loose(ctx.db);
  const { data: o } = await db.from("opening").select("id, title, status, is_public").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  if (!o) notFound();
  const [{ data: f }, { data: qrows }, { data: s }, { data: rs }] = await Promise.all([
    db.from("apply_form").select("status, short_code, builtin, intro").eq("org_id", ctx.org.id).eq("opening_id", o.id).maybeSingle(),
    db.from("apply_question").select("*").eq("org_id", ctx.org.id).eq("opening_id", o.id).order("position").order("id"),
    db.from("settings").select("sub_address").eq("org_id", ctx.org.id).maybeSingle(),
    db.from("recruit_settings").select("consent_text").eq("org_id", ctx.org.id).maybeSingle(),
  ]);
  const sub = s?.sub_address as string | undefined;
  const h = await headers();
  const host = (h.get("host") ?? "").split(",")[0];
  const origin = host ? `https://${host}` : "";
  const questions: DraftQuestion[] = (qrows ?? []).map((q: Record<string, unknown>) => ({
    id: q.id as number, label: q.label as string, help: (q.help as string | null) ?? "", kind: q.kind as DraftQuestion["kind"], required: !!q.required,
    options: (q.options as string[]) ?? [], on_fail: q.on_fail as DraftQuestion["on_fail"], ok_values: (q.ok_values as string[]) ?? [],
    min_num: q.min_num == null ? "" : String(q.min_num), max_num: q.max_num == null ? "" : String(q.max_num),
  }));
  const published = f?.status === "published";
  const live = o.status === "open" && o.is_public && !!sub;
  const preview: PublicForm = {
    published: true, intro: f?.intro ?? null, builtin: (f?.builtin ?? {}) as Record<string, Mode>,
    questions: questions.map((q, i) => ({ id: q.id ?? -(i + 1), label: q.label || "(untitled question)", help: q.help || null, kind: q.kind, required: q.required, options: q.kind === "yes_no" ? ["Yes", "No"] : q.options })),
  };
  const code = f?.short_code as string | undefined;
  const short = code && origin ? shortLink(origin, code) : null;
  const qr = short ? qrSvg(shortLink(origin, code!, "qr"), 200).svg : null;

  return (
    <div>
      <PageHeader title={`Application form: ${o.title}`} sub={<Status tone={published ? "ok" : "warn"}>{published ? "Live" : "Draft"}</Status>}>
        <Link href={`/recruitment/openings/${o.id}`} className={btnGhost}>Back to the opening</Link>
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Section title="Design the form">
            <FormBuilder opening={o.id} published={published} initial={{ builtin: (f?.builtin ?? {}) as Record<string, Mode>, intro: f?.intro ?? "", questions }} />
          </Section>
          <Section title="Preview" desc="This is what a candidate sees once the form is published (as last saved). Nothing is sent from here.">
            <ApplyForm sub={sub ?? "preview"} opening={o.id} consent={rs?.consent_text ?? "I agree that this organisation may keep and use the details I submit to consider me for jobs."} form={preview} preview />
          </Section>
        </div>
        <div className="space-y-4">
          <Section title="Share" desc={live ? undefined : "Open the post and make it public to use these links."}>
            {sub && code && origin ? (
              <div className="space-y-3 text-[13px]">
                <CopyBox label="Link" value={applyLink(origin, sub, o.id)} />
                <CopyBox label="Short link (WhatsApp, ads, notice boards)" value={short ?? ""} />
                {qr && (
                  <div>
                    <p className="mb-1 font-medium text-cx-text">QR code</p>
                    <div className="inline-block rounded border border-cx-line bg-white p-1" dangerouslySetInnerHTML={{ __html: qr }} />
                    <p className="mt-1 text-cx-muted">Scans are tagged <span className="font-mono">qr</span>. Right-click to save the picture, or print this page.</p>
                  </div>
                )}
                <div>
                  <p className="mb-1 font-medium text-cx-text">Where did they come from?</p>
                  <p className="mb-2 text-cx-muted">Add <span className="font-mono">?src=name</span> to any link and each application records where it came from. Ready-made short links:</p>
                  <ul className="space-y-1.5">{SOURCES.map((x) => <li key={x}><CopyBox label={x} value={shortLink(origin, code, x)} compact /></li>)}</ul>
                </div>
                <div>
                  <p className="mb-1 font-medium text-cx-text">Put the form on your own website</p>
                  <textarea readOnly rows={4} value={embedSnippet(origin, sub, o.id, o.title)} onFocus={(e) => e.currentTarget.select()} aria-label="Embed code" className={inputCls + " font-mono text-[12px]"} />
                </div>
              </div>
            ) : <p className="text-cx-muted">Save the form once to get its links.</p>}
          </Section>
          <Section title="Answers">
            <p className="text-[13px] text-cx-muted">Each candidate&apos;s answers show on their page. Download all answers for this opening as a spreadsheet:</p>
            <a href={`/recruitment/openings/${o.id}/form/answers`} className={btnGhost + " mt-2"}>Download answers (CSV)</a>
          </Section>
        </div>
      </div>
    </div>
  );
}
