import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SchoolEmblem } from "@/components/brand";
import { getBrand } from "@/lib/brand-server";
import { OPAC_TYPE, getPublicBook, getPublicInfo } from "@/lib/data/opac";
import { fmtDay } from "@/components/library/shared";

// One title on the public catalogue: where it is shelved and whether a copy is in. Never who has it.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Library catalogue", robots: { index: false, follow: false } };

export default async function PublicBookPage({ params }: { params: Promise<{ id: string }> }) {
  const [brand, { id }] = await Promise.all([getBrand(), params]);
  if (brand.slug && (brand.status === "closed" || brand.status === "archived")) {
    const { Closed } = await import("@/components/closed");
    return <Closed name={brand.name} archived={brand.status === "archived"} />;
  }
  const n = Number(id);
  if (!brand.schoolId || !Number.isInteger(n) || n <= 0) notFound();
  const info = await getPublicInfo(brand.schoolId);
  const book = info.enabled ? await getPublicBook(brand.schoolId, n) : null;
  if (!book) notFound();
  const rows: [string, string | number | null][] = [
    ["Author", book.author], ["Publisher", book.publisher], ["Year", book.year], ["Type", OPAC_TYPE[book.type] ?? book.type],
    ["Subject", book.subject || book.category], ["Language", book.language], ["ISBN", book.isbn],
    ["Library", book.branch], ["Shelf", book.shelf], ["Rack", book.rack],
  ];
  return (
    <div className="min-h-dvh bg-paper">
      <header className="border-b border-hair">
        <div className="mx-auto flex w-full max-w-4xl items-center gap-3 px-5 py-4 sm:px-8">
          <SchoolEmblem size={48} logo={brand.logo} monogram={brand.monogram} name={brand.name} />
          <div className="leading-tight">
            <div className="text-[16px] font-semibold text-ink-900">{brand.name}</div>
            {brand.place && <div className="text-[13px] text-ink-500">{brand.place}</div>}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl px-5 py-8 sm:px-8">
        <Link href="/opac" className="text-[13px] text-[#2a5ee0] hover:underline">Back to the catalogue</Link>
        <h1 className="t-h1 mt-2 text-ink-900">{book.title}</h1>
        <p className="mt-1 text-[14px] text-ink-500">
          {book.copies <= 0 ? "No copies" : book.available > 0 ? `${book.available} of ${book.copies} copies are in the library.` : `All copies are out${book.expected_back ? `; the first is due back on ${fmtDay(book.expected_back)}` : ""}.`}
        </p>
        <dl className="mt-5 grid max-w-xl grid-cols-[120px_1fr] gap-x-4 gap-y-2 text-[14px]">
          {rows.filter(([, v]) => v != null && v !== "").map(([k, v]) => (<div key={k} className="contents"><dt className="text-ink-500">{k}</dt><dd className="text-ink-900">{v}</dd></div>))}
        </dl>
        {book.summary && <p className="mt-5 max-w-xl text-[14px] text-ink-900">{book.summary}</p>}
        <p className="mt-6 text-[13px] text-ink-500">To borrow or reserve a book, ask at the library or sign in to your account.</p>
      </main>
    </div>
  );
}
