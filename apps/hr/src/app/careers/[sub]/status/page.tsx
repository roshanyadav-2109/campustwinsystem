import Link from "next/link";
import { notFound } from "next/navigation";
import { CareersFrame, loadBrand } from "../public-frame";
import { StatusForm } from "./status-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Application status", robots: { index: false, follow: false } };

export default async function Status({ params }: { params: Promise<{ sub: string }> }) {
  const sub = (await params).sub.toLowerCase();
  const brand = await loadBrand(sub);
  if (!brand) notFound();
  return (
    <CareersFrame page={brand} sub={sub}>
      <Link href={`/careers/${sub}`} className="text-[13px] text-cx-link hover:underline">All posts</Link>
      <h1 className="mt-2 text-[24px] font-semibold text-cx-text">Check your application</h1>
      <p className="mb-5 mt-1 text-[14px] text-cx-text-2">Enter the email you applied with and the reference shown when you applied.</p>
      <StatusForm sub={sub} />
    </CareersFrame>
  );
}
