import { redirect } from "next/navigation";
import { safeNext } from "@/lib/auth/gate";
import { createClient } from "@/lib/supabase";
import { AuthFrame } from "@/components/auth-frame";
import { ActionForm, Submit } from "@/components/action-form";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { nameThisDevice } from "./actions";

export const metadata = { title: "Name this computer" };
export const dynamic = "force-dynamic";

export default async function DeviceName({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const { data } = await (await createClient()).auth.getClaims();
  if (!data?.claims?.sub) redirect("/login");
  return (
    <AuthFrame title="Name this computer" sub="It is new to us.">
      <ActionForm action={nameThisDevice} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <div><label htmlFor="name" className={labelCls}>Name of this computer</label><input id="name" name="name" maxLength={60} required placeholder="Admissions desk PC" className={`${inputCls} !h-11`} autoFocus /></div>
        <Submit className={`${btnPrimary} !h-11 !text-[15px] w-full`} pending="Saving">Save and continue</Submit>
      </ActionForm>
    </AuthFrame>
  );
}
