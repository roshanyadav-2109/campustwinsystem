import { requireRecruiter } from "@/lib/context";
import { NoticeList } from "../../s/notifications/list";

export const metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

export default async function RecruiterNotifications() {
  const c = await requireRecruiter();
  return <NoticeList c={c} prefix="/r" />;
}
