import { redirect } from "next/navigation";

// The call is part of the app's frame now (src/components/call/call-dock.tsx); an old link to this page opens it over the home page.
export default function CallPage() { redirect("/dashboard#call"); }
