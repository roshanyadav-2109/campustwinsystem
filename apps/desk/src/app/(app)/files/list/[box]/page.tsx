import { notFound } from "next/navigation";
import { BOX_KEYS } from "@/lib/eoffice";
import { FileList } from "../../file-list";

export const metadata = { title: "Files" };
export const dynamic = "force-dynamic";

export default async function FileBox({ params, searchParams }: { params: Promise<{ box: string }>; searchParams: Promise<{ q?: string; days?: string }> }) {
  const { box } = await params;
  const sp = await searchParams;
  if (!BOX_KEYS.includes(box) || box === "inbox") notFound();
  const days = /^\d+$/.test(sp.days ?? "") ? Math.min(365, Math.max(1, Number(sp.days))) : 3;
  return <FileList box={box} days={days} q={(sp.q ?? "").trim().slice(0, 80)} />;
}
