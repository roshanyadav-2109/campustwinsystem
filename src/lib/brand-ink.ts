/** A brand colour deep enough for white words and icons on it: a light one (yellow, sky blue) is deepened until they can be read. */
export function brandInk(hex: string | null | undefined, fallback = "#c8102e"): string {
  let h = (hex ?? "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, "$&$&");
  if (!/^[0-9a-f]{6}$/i.test(h)) return fallback;
  let c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const light = () => c.map((x) => (x < 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((n, x, i) => n + x * [0.2126, 0.7152, 0.0722][i], 0);
  while (1.05 / (light() + 0.05) < 4.6) c = c.map((x) => x * 0.97);
  return "#" + c.map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
}
