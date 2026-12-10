"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// TPO heads only (plc.save_settings / plc.set_logo check again).
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const lines = (s: string) => [...new Set(s.split(/[\n,]/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean))];

export async function saveInstitution(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  // the IT coordinator too (0978); plc.save_settings decides again
  if (!ctx.isHead && !ctx.it) return { error: "Only a TPO head can change the settings." };
  const campuses = lines(str(f, "campuses"));
  const departments = lines(str(f, "departments"));
  if (campuses.length > 50 || departments.length > 200) return { error: "Too many campuses or departments." };
  const colour = str(f, "colour");
  const email = str(f, "contact_email").toLowerCase();
  const website = str(f, "website");
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid contact email." };
  if (website && !/^https:\/\//.test(website)) return { error: "The website should start with https://" };
  const { error } = await loose(ctx.db).rpc("save_settings", {
    p_org: ctx.org.id,
    p: {
      display_name: str(f, "display_name"), brand_name: str(f, "brand_name"), colour: /^#[0-9a-fA-F]{6}$/.test(colour) ? colour : "#1f2937",
      org_kind: str(f, "org_kind") === "university" ? "university" : "college", campuses, departments,
      contact_email: email, phone: str(f, "phone"), address: str(f, "address"), website,
    },
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Settings saved." };
}

export async function saveLogo(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only a TPO head can change the logo." };
  const file = f.get("logo");
  let data = "";
  if (str(f, "remove") !== "1") {
    if (!(file instanceof File) || !file.size) return { error: "Choose a PNG, JPEG or WebP image." };
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return { error: "The logo must be a PNG, JPEG or WebP image." };
    if (file.size > 200_000) return { error: "The logo must be smaller than 200 KB." };
    data = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;
  }
  const { error } = await loose(ctx.db).rpc("set_logo", { p_org: ctx.org.id, p_logo: data });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: data ? "Logo saved." : "Logo removed." };
}
