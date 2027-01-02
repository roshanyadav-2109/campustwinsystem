import type { Metadata } from "next";
import { AuthMain } from "@/components/auth/brand-top";
import { SchoolEmblem } from "@/components/brand";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPUSTWIN } from "@/lib/brand-server";
import { oncePerInstitution, type Mine } from "@/lib/app-host";

export const metadata: Metadata = { title: "Select your institution" };

// Only for someone in two or more institutions (a student on a second programme, a parent with children in two schools).
export default async function ChooseInstitution() {
  const { data, error } = await (await createClient()).rpc("my_institutions" as never);
  const mine = oncePerInstitution((data ?? []) as Mine[]);
  const { data: logos } = mine.length
    ? await createAdminClient().from("school").select("id, logo_url, monogram").in("id", mine.map((m) => m.school_id)) : { data: [] };
  const look = new Map((logos ?? []).map((l) => [l.id, l]));
  return (
    <AuthMain brand={CAMPUSTWIN}>
      <div className="w-full max-w-[372px]">
        <h1 className="text-center text-[26px] font-semibold leading-8 tracking-[-0.02em]">{error ? "Couldn't load this" : "Select your institution"}</h1>
        {error && <a href="/open" className="mt-7 flex h-[52px] items-center justify-center rounded-[8px] bg-[#c8102e] text-[16px] font-semibold text-white">Try again</a>}
        <ul className="mt-7 space-y-3">
          {mine.map((m) => {
            const l = look.get(m.school_id);
            const logo = l?.logo_url?.trim();
            return (
              <li key={m.slug}>
                <a href={`/open?to=${encodeURIComponent(m.slug)}`} className="flex min-h-[72px] items-center gap-4 rounded-[12px] bg-[#f3f4f6] px-4 py-3 active:bg-[#e8eaee]">
                  <SchoolEmblem size={44} logo={logo && logo !== "none" ? logo : ""} monogram={l?.monogram || m.name} name={m.name} className="shrink-0" />
                  <span className="min-w-0 flex-1 text-[16px] font-medium leading-[22px]">{m.name}</span>
                </a>
              </li>
            );
          })}
        </ul>
        <p className="mt-7 text-center text-[14px]"><a href="/auth/signout" className="inline-block py-2 font-medium text-[#0b47c9]">Log out</a></p>
      </div>
    </AuthMain>
  );
}
