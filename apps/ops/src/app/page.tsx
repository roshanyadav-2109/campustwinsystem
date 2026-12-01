import { redirect } from "next/navigation";

// The proxy sends signed-in people to /home; everyone else signs in.
export default function Root() {
  redirect("/login");
}
