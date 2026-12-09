import { serviceClient } from "@/lib/service";
import { submitCsat } from "@/lib/csat-action";
import { ActionForm, Submit } from "@/components/action-form";
import { btnPrimary, labelCls, inputCls } from "@/components/ui";

// "How did we do?" for the tracking page (/t/<token>). Shows nothing unless the request is resolved and ratings are
// collected for its type; shows the given rating afterwards. Package C owns this file; the tracking page just renders
// <Csat token={token} />.
export async function Csat({ token }: { token: string }) {
  const { data } = await serviceClient("desk").rpc("csat_state", { p_token: token });
  const st = (data ?? {}) as { eligible?: boolean; score?: number | null };
  if (!st.eligible) return null;
  if (st.score) {
    return (
      <section className="rounded-[10px] border border-cx-line bg-cx-card p-5">
        <h2 className="text-[16px] font-semibold text-cx-text">Your rating</h2>
        <p className="mt-1 text-[14px] text-cx-text-2">You rated this {st.score} out of 5.</p>
      </section>
    );
  }
  return (
    <section className="rounded-[10px] border border-cx-line bg-cx-card p-5">
      <h2 className="text-[16px] font-semibold text-cx-text">How did we do?</h2>
      <ActionForm action={submitCsat} className="mt-3 space-y-3">
        <input type="hidden" name="token" value={token} />
        <fieldset>
          <legend className={labelCls}>Rate our help (5 is best)<span className="text-cx-bad" aria-hidden="true"> *</span></legend>
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className="cursor-pointer">
                <input type="radio" name="score" value={n} required className="peer sr-only" />
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-cx-line-strong bg-cx-card text-[14px] text-cx-text peer-checked:border-cx-text peer-checked:bg-cx-text peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-cx-text">{n}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div><label htmlFor="csat-comment" className={labelCls}>Anything to add (optional)</label><textarea id="csat-comment" name="comment" rows={3} maxLength={1000} className={inputCls} /></div>
        <Submit className={btnPrimary}>Send rating</Submit>
      </ActionForm>
    </section>
  );
}
