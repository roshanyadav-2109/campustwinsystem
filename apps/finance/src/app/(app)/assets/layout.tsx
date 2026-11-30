import { requireBooks } from "@/lib/context";
import { Tabs } from "@/components/tabs";

export default async function AssetsLayout({ children }: { children: React.ReactNode }) {
  await requireBooks();
  return (
    <div>
      <Tabs items={[{ href: "/assets", label: "Register", exact: true }, { href: "/assets/classes", label: "Classes and rates" }, { href: "/assets/depreciation", label: "Depreciation and schedules" }]} />
      {children}
    </div>
  );
}
