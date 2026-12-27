import { createCipheriv, createHash, randomBytes } from "node:crypto";

// Paytm's checksum, the same as CampusTwin's (src/core/payments/answers.ts).
// Paytm's own library (github.com/paytm/Paytm_Node_Checksum), read on 27 Dec 2026: sha256(text|salt) in hex, then the salt, then
// AES-128-CBC with the 16-character merchant key and Paytm's fixed IV, in base64.
export const PAYTM_IV = "@@@@&&&&####$$$$";
export function paytmChecksum(text: string, merchantKey: string, salt = randomBytes(3).toString("base64")): string {
  const hash = createHash("sha256").update(`${text}|${salt}`).digest("hex") + salt;
  const c = createCipheriv("aes-128-cbc", Buffer.from(merchantKey, "utf8"), Buffer.from(PAYTM_IV, "utf8"));
  return Buffer.concat([c.update(hash, "utf8"), c.final()]).toString("base64");
}
