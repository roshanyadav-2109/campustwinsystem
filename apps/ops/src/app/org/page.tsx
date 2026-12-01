import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { loose } from "@/lib/loose";
import { requireStrong } from "@/lib/strong";
import { Frame } from "../two-step/shared";

export const metadata = { title: "Choose institution" };
export const dynamic = "force-dynamic";

type Inst = { school_id: number; slug: string; name: string };

// Someone on the staff of several institutions picks one (remembered in the ops_org cookie by /org/choose).
export default async function OrgPicker({ searchParams }: { searchParams: Promise<{ none?: string }> }) {
  const sp = await searchParams;
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  if (!data?.claims?.sub) redirect("/login");
  await requireStrong(data.claims);
  const { data: list, error } = await loose(db).rpc("ops_my_institutions");
  if (error) throw new Error("Institution lookup failed");
  const mine = (list ?? []) as Inst[];
  if (!mine.length) redirect("/no-access");
  if (mine.length === 1 && !sp.none) redirect(`/org/choose?slug=${encodeURIComponent(mine[0].slug)}`);
  return (
    <Frame title="Choose an institution" sub={sp.none ? "You have no Operations role at the institution that was open. Choose another one." : "You are on the staff of more than one institution. Which one are you working in?"}>
      <ul className="divide-y divide-cx-line overflow-hidden rounded-[10px] border border-cx-line bg-cx-card">
        {mine.map((i) => (
          <li key={i.slug}>
            {/* a plain link: choosing sets a cookie, so it must never be prefetched */}
            <a href={`/org/choose?slug=${encodeURIComponent(i.slug)}`} className="block px-4 py-3 text-[14px] text-cx-text hover:bg-cx-raised">{i.name}</a>
          </li>
        ))}
      </ul>
    </Frame>
  );
}
