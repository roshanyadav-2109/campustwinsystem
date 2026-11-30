import { Tabs } from "@/components/tabs";

export default function GstLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <Tabs items={[
        { href: "/gst", label: "Returns", exact: true },
        { href: "/gst/items", label: "Items (HSN and SAC)" },
        { href: "/gst/settings", label: "GST settings" },
      ]} />
      {children}
    </div>
  );
}
