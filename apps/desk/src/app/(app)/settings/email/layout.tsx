import { Tabs } from "@/components/tabs";

export default function EmailLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <Tabs items={[
        { href: "/settings/email", label: "Addresses", exact: true },
        { href: "/settings/email/routing", label: "Sorting rules" },
        { href: "/settings/email/sending", label: "Sending" },
        { href: "/settings/email/templates", label: "Email texts" },
      ]} />
      {children}
    </div>
  );
}
