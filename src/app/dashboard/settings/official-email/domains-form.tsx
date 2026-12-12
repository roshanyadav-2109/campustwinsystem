"use client";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { saveOfficialDomains } from "./actions";

export function DomainsForm({ domains }: { domains: string[] }) {
  const [state, action, pending] = useActionState(saveOfficialDomains, null);
  return (
    <form action={action} className="max-w-xl space-y-3">
      <Field label={<>Domains, one on each line <span className="text-down">*</span></>} htmlFor="domains" hint="For example college.edu. Gmail, Yahoo, Outlook and other public domains cannot be added.">
        <Textarea id="domains" name="domains" rows={5} defaultValue={domains.join("\n")} placeholder="college.edu" />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Saving" : "Save"}</Button>
        {state?.ok && <span className="text-[13px] text-ink-700">{state.ok}</span>}
        {state?.error && <span role="alert" className="text-[13px] text-down">{state.error}</span>}
      </div>
    </form>
  );
}
