import "server-only";
import { createClient } from "@/lib/supabase/server";

// Who may change what on Settings → Files and storage (0262):
//  storage  - connect the institution's Drive/OneDrive, invites, where files are kept, where hand-ins go, how long
//             files are kept: the ERP coordinator (0272); with none, the head of the institution (Management), or the
//             office where there is no head;
//  homework - kinds, sizes, files per hand-in, who may attach: the principal, the office or the head.
export type FileRoles = { storage: boolean; homework: boolean; management_here: boolean; title: string; erp_here?: boolean; erp_names?: string | null };
export async function getFileRoles(): Promise<FileRoles> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_file_roles" as never);
  return (data as FileRoles | null) ?? { storage: false, homework: false, management_here: false, title: "Management" };
}
export const STORAGE_REFUSED = "Only the ERP coordinator (or, where there is none, the head of the institution or the office) can change this. See Who to contact.";
