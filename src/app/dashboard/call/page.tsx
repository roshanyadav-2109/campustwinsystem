import { getSession } from "@/lib/session";
import { callOn } from "@/lib/voice";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { getMyChildren } from "@/lib/data/analytics";
import { EmptyState } from "@/components/ui/empty";
import { PageHead } from "@/ui/parts";
import { CallScreen } from "@/components/call/call-screen";

export const metadata = { title: "Call" };
// The voice call (1175). Opened by a full page load, because only this address may ask for the microphone (next.config.ts).
export default async function CallPage() {
  const s = await getSession(), on = s && (await callOn(s));
  if (!s || !on) return <EmptyState art="no-access" title="Voice call is not on here" hint="Your institution can ask CampusTwin to switch it on." />;
  const kids = s.role === "guardian" ? await getMyChildren() : [], chosen = await chosenChildCookie();
  return (
    <div>
      <PageHead title="Call" />
      <CallScreen kids={kids.map((k) => ({ id: k.id, name: k.full_name }))} child={kids.find((k) => k.id === chosen)?.id ?? kids[0]?.id ?? null} test={!on.ready} />
    </div>
  );
}
