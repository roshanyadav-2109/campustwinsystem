import { requireHead } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";

// Messages (admissions head): templates, one message to many enquiries, and what is waiting to go.
export default async function MessagesLayout({ children }: { children: React.ReactNode }) {
  await requireHead();
  return (
    <div>
      <PageHeader title="Messages" sub="Email, SMS and WhatsApp to enquiries and applicants." />
      <Tabs items={[
        { href: "/messages", label: "Templates", exact: true },
        { href: "/messages/send", label: "Send to many" },
        { href: "/messages/outbox", label: "Sent and waiting" },
      ]} />
      {children}
    </div>
  );
}
