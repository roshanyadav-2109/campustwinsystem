import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { fmtDate } from "@/lib/format";
import { PrintButton } from "@/components/people/print-button";

export const metadata = { title: "Letter" };
export const dynamic = "force-dynamic";

// A finished letter, laid out to print. "Print or save as PDF" uses the browser's own PDF, so no
// PDF code runs on the server.
export default async function LetterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const { db, org } = await getCtx();
  const { data: l } = await db.from("letter").select("id, number, issued_on, subject, body, employee_id").eq("org_id", org.id).eq("id", Number(id)).maybeSingle();
  if (!l) notFound();
  await db.rpc("note_private_view", { p_org: org.id, p_employee: l.employee_id, p_what: "letter_open" });

  return (
    <div className="min-h-dvh bg-white text-black">
      <div className="mx-auto flex max-w-[800px] items-center gap-3 px-6 pt-5 print:hidden">
        <PrintButton />
      </div>
      <article className="mx-auto max-w-[800px] px-6 py-8 print:px-0 print:py-0">
        <header className="mb-8 border-b border-black pb-3">
          <p className="text-[20px] font-semibold">{org.name}</p>
        </header>
        <div className="whitespace-pre-wrap font-serif text-[15px] leading-7">{l.body}</div>
        <footer className="mt-10 text-[11px] text-gray-500 print:fixed print:bottom-4">Letter {l.number}, {fmtDate(l.issued_on)}</footer>
      </article>
    </div>
  );
}
