import { redirect } from "next/navigation";

// Batch groups and chapters share one screen: /chapters.
export default function Groups() {
  redirect("/chapters");
}
