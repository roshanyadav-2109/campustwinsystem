import { headers } from "next/headers";

/** A phone gets its own home (src/phone/home); tablets and computers get the wide one. Decided here, not with CSS, so only one is read and sent. */
export const onPhone = async () => /Mobi/i.test((await headers()).get("user-agent") ?? "");
