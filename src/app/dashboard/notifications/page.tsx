import { redirect } from "next/navigation";

// Notifications open in the side panel (src/components/notifications/bell.tsx); links already sent out still lead there.
export default function NotificationsPage() {
  redirect("/dashboard?notifications=1");
}
