import { redirect } from "next/navigation";
import { getOpsCtx as getItCtx } from "@/lib/context";
import { itDesk, IT_PRODUCT, TICKET_PRODUCTS, PRIORITIES } from "@/lib/it";
import { PageHeader, Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { newTicket } from "../actions";

export const metadata = { title: "New ticket" };
export const dynamic = "force-dynamic";

// A new ticket to Eternity. "Raise to Eternity" on the Issues page fills the title, the product and the problem's details.
export default async function NewTicket({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await getItCtx();
  if (!(await itDesk(ctx)).desk) redirect(ctx.itOnly ? "/it" : "/home");
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const product = TICKET_PRODUCTS.some(([p]) => p === one("product")) ? one("product") : IT_PRODUCT;
  const context = one("context").slice(0, 4000);
  return (
    <div className="max-w-[720px]">
      <PageHeader title="New ticket" sub="Eternity's team replies here." />
      <Section>
        <ActionForm action={newTicket} className="grid gap-3">
          <input type="hidden" name="idem" value={crypto.randomUUID()} />
          <input type="hidden" name="context" value={context} />
          <div><label className={labelCls} htmlFor="t-title">Title</label><input id="t-title" name="title" required maxLength={200} defaultValue={one("title").slice(0, 200)} className={inputCls} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className={labelCls} htmlFor="t-product">Product</label>
              <select id="t-product" name="product" required defaultValue={product} className={inputCls}>{TICKET_PRODUCTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="t-priority">Priority</label>
              <select id="t-priority" name="priority" required defaultValue="normal" className={inputCls}>{PRIORITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          </div>
          <div><label className={labelCls} htmlFor="t-body">What happened</label><textarea id="t-body" name="body" required rows={6} maxLength={5000} className={inputCls} /></div>
          {context && <p className="text-[12.5px] text-cx-muted">The problem&apos;s details from the Issues page go with it.</p>}
          <div><Submit className={btnPrimary} pending="Sending">Send</Submit></div>
        </ActionForm>
      </Section>
    </div>
  );
}
