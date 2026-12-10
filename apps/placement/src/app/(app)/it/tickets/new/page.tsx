import { requireIt } from "@/lib/context";
import { PRODUCTS, PRIORITIES } from "@/lib/it";
import { PageHeader, Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { newTicket } from "../../actions";

export const metadata = { title: "New ticket to Eternity" };
export const dynamic = "force-dynamic";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

// A new ticket to Eternity. From Issues the title, product and the issue itself (context) come filled in.
export default async function NewTicket({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireIt();
  const sp = await searchParams;
  const product = PRODUCTS.some(([c]) => c === sp.product) ? sp.product! : "placement";
  const context = (sp.context ?? "").slice(0, 15000);
  return (
    <div className="max-w-[720px] space-y-4">
      <PageHeader title="New ticket to Eternity" sub="Eternity's support team answers here. Don't paste passwords or people's private details." />
      <Section>
        <ActionForm action={newTicket} className="space-y-3">
          <input type="hidden" name="idem" value={crypto.randomUUID()} />
          {context && <input type="hidden" name="context" value={context} />}
          <div>
            <label htmlFor="t-title" className={labelCls}>Title<Req /></label>
            <input id="t-title" name="title" required minLength={3} maxLength={200} defaultValue={(sp.title ?? "").slice(0, 200)} className={inputCls} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="t-product" className={labelCls}>Product<Req /></label>
              <select id="t-product" name="product" required defaultValue={product} className={inputCls}>
                {PRODUCTS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="t-priority" className={labelCls}>Priority<Req /></label>
              <select id="t-priority" name="priority" required defaultValue="normal" className={inputCls}>
                {PRIORITIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="t-body" className={labelCls}>What is wrong<Req /></label>
            <textarea id="t-body" name="body" required rows={6} maxLength={8000} className={inputCls} placeholder="What you see, where, and since when." />
          </div>
          {context && <p className="text-[12.5px] text-cx-muted">The issue from the Issues page is attached.</p>}
          <Submit className={btnPrimary} pending="Sending">Send to Eternity</Submit>
        </ActionForm>
      </Section>
    </div>
  );
}
