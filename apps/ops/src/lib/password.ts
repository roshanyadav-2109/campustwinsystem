// Password rules for Eternity Operations: at least 10 characters, not a very common one, not the email.
const COMMON = new Set([
  "password", "password1", "password12", "password123", "password1234", "passw0rd123", "qwerty", "qwerty123", "qwertyuiop", "qwerty12345",
  "1234567890", "12345678", "123456789", "0123456789", "1111111111", "0000000000", "1234512345", "abcdefghij", "abcd123456", "iloveyou",
  "iloveyou123", "welcome123", "welcome1234", "admin12345", "administrator", "letmein123", "changeme123", "changeme", "football123", "monkey1234",
  "dragon1234", "sunshine123", "princess123", "india12345", "india123456", "eternity123", "campustwin", "campustwin1", "hrmanager", "school12345",
  "school@123", "welcome@123", "password@123", "admin@12345", "test123456", "qazwsxedc", "1q2w3e4r5t", "asdfghjkl", "asdfghjkl1", "zxcvbnm123",
]);

/** An error message, or null when the password is acceptable. */
export function passwordProblem(pw: string, email?: string | null): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  if (pw.length > 128) return "Use at most 128 characters.";
  const flat = pw.toLowerCase().replace(/\s+/g, "");
  if (COMMON.has(flat) || /^(.)\1+$/.test(flat)) return "That password is too common. Choose another.";
  if (email) {
    const local = email.toLowerCase().split("@")[0];
    if (local.length >= 4 && flat.includes(local)) return "Do not use your email in your password.";
  }
  if (new Set(flat).size < 4) return "Use a more varied password.";
  return null;
}
