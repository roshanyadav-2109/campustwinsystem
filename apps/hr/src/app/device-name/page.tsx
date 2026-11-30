import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase";
import { ActionForm, Submit } from "@/components/action-form";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { Frame } from "../two-step/shared";
import { nameThisDevice } from "./actions";

export const metadata = { title: "Name this computer" };
export const dynamic = "force-dynamic";

export default async function DeviceName({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const { data } = await (await createClient()).auth.getClaims();
  if (!data?.claims?.sub) redirect("/login");
  return (
    <Frame title="New computer: give it a name" sub="This login is being used from a computer we have not seen before. Name it so the access log and your HR Head can tell which computer did what, for example Accounts office PC or Reception desk.">
      <div className="rounded-[10px] border border-cx-line bg-cx-card p-5">
        <ActionForm action={nameThisDevice} className="space-y-4">
          <input type="hidden" name="next" value={next} />
          <div><label htmlFor="name" className={labelCls}>Name of this computer</label><input id="name" name="name" maxLength={60} required className={inputCls} autoFocus /></div>
          <Submit className={`${btnPrimary} w-full`} pending="Saving">Save and continue</Submit>
        </ActionForm>
      </div>
    </Frame>
  );
}
