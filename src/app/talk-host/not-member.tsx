import { EmptyState } from "@/components/ui/empty";
import type { TalkEntry } from "./entry";

export function NotMember({ entry }: { entry: TalkEntry }) {
  return (
    <div className="space-y-3">
      <EmptyState art="nothing-yet" title={entry.reason ?? `You're not a member of ${entry.name}.`}
        hint={`${entry.name} is for the students and staff of its institution. Sign in with the account your institution has on record for you.`} />
      <p className="text-center text-[13px]"><a href="/auth/signout" className="font-medium text-[#0F6CBD] hover:underline">Sign in with another account</a></p>
    </div>
  );
}
