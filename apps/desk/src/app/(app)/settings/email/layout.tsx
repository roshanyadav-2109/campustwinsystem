import { Tabs } from "@/components/tabs";

export default function EmailLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <Tabs items={[
        { href: "/settings/email", label: "Addresses and receiving", exact: true },
        { href: "/settings/email/routing", label: "Routing rules" },
        { href: "/settings/email/sending", label: "Sending" },
        { href: "/settings/email/templates", label: "Email templates" },
      ]} />
      {children}
    </div>
  );
}
