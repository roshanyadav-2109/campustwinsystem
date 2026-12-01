import { requireOffice } from "@/lib/context";
import { NoticeList } from "../../s/notifications/list";

export const metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

export default async function OfficeNotifications() {
  const c = await requireOffice();
  return <NoticeList c={c} prefix="/office" />;
}
