"use client";
import { ActionForm, Submit } from "@/components/action-form";
import { btnGhost } from "@/components/ui";
import { sendFeedback } from "@/app/help/[code]/kb/actions";

// "Was this helpful?" under a public article.
export function ArticleFeedback({ code, slug }: { code: string; slug: string }) {
  return (
    <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-cx-line pt-4">
      <span className="text-[13.5px] text-cx-text-2">Was this helpful?</span>
      {(["yes", "no"] as const).map((k) => (
        <ActionForm key={k} action={sendFeedback}>
          <input type="hidden" name="code" value={code} /><input type="hidden" name="slug" value={slug} /><input type="hidden" name="kind" value={k} />
          <Submit className={btnGhost} pending="Sending">{k === "yes" ? "Yes" : "No"}</Submit>
        </ActionForm>
      ))}
    </div>
  );
}
