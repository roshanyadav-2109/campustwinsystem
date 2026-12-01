import { requireStudent } from "@/lib/context";
import { NoticeList } from "./list";

export const metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

export default async function StudentNotifications() {
  const c = await requireStudent();
  return <NoticeList c={c} prefix="/s" />;
}
