import "server-only";
import { cache } from "react";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

export type MyRecord = {
  member_id: number; status: "pending" | "verified" | "rejected"; name: string; batch_year: number | null; verified_via: string | null; reason: string | null;
  proofs: { id: number; kind: string; status: string; reason: string | null; at: string }[];
};

// The signed-in person's own alumnus record, whatever its status (pending and declined alumni have no directory access,
// so this goes through alum.my_verification). Null when the person is office staff with no alumnus record.
export const getMyRecord = cache(async (): Promise<MyRecord | null> => {
  const { db, org } = await getCtx();
  const { data } = await loose(db).rpc("my_verification", { p_org: org.id });
  return (data as MyRecord | null) ?? null;
});
