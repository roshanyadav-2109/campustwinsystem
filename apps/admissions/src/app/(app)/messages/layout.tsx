import { requireHead } from "@/lib/context";
import { PageHeader } from "@/components/ui";

// Messages (admissions head): templates, one message to many enquiries, and what is waiting to go.
export default async function MessagesLayout({ children }: { children: React.ReactNode }) {
  await requireHead();
  return (
    <div>
      <PageHeader title="Messages" />
      {children}
    </div>
  );
}
