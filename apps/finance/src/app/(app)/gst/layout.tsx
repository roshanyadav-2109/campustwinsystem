import { Tabs } from "@/components/tabs";
import { getCtx } from "@/lib/context";

export default async function GstLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  const head = ctx.hasAny(["owner", "finance_head"]);
  return (
    <div>
      <Tabs items={[
        { href: "/gst", label: "Returns", exact: true },
        { href: "/gst/items", label: "Items (HSN and SAC)" },
        ...(head ? [{ href: "/gst/settings", label: "GST settings" }] : []),
      ]} />
      {children}
    </div>
  );
}
