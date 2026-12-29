import { headers } from "next/headers";

/** A phone gets its own screens (src/phone); tablets and computers get the wide ones. Decided here, not with CSS, so only one is read and sent. */
export const onPhone = async () => /Mobi/i.test((await headers()).get("user-agent") ?? "");
