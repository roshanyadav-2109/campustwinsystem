// The sign-in marks (owner, 25 Dec 2026: official Google, Microsoft and Zoho logos, with permission; an iOS-style fingerprint).
export function GoogleMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  );
}
export function MicrosoftMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 21 21" aria-hidden>
      <rect x="1" y="1" width="9" height="9" fill="#F25022" /><rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" /><rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  );
}
export function ZohoMark({ size = 34 }: { size?: number }) {
  const tile = (x: number, w: number, deg: number, fill: string, ch: string) => (
    <g transform={`rotate(${deg} ${x + w / 2} 14)`}><rect x={x} y="4" width={w} height="20" rx="3" fill={fill} />
      <text x={x + w / 2} y="19" fontFamily="Arial Black, Arial" fontWeight="900" fontSize="12" fill="#fff" textAnchor="middle">{ch}</text></g>
  );
  return <svg width={size} height={Math.round((size * 28) / 68)} viewBox="0 0 68 28" aria-hidden>{tile(1, 16, -8, "#E42527", "Z")}{tile(18, 16, 6, "#089949", "O")}{tile(35, 16, -6, "#226DB4", "H")}{tile(52, 15, 8, "#F9B21D", "O")}</svg>;
}
export function TouchIdMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#ff2d55" strokeWidth={1.6} strokeLinecap="round" aria-hidden>
      <path d="M4.8 7.6A8.6 8.6 0 0 1 19.2 7.6" /><path d="M3.4 12.2a8.6 8.6 0 0 1 .6-2.6" /><path d="M20.6 12.4c.1 1.6-.1 3.2-.6 4.7" />
      <path d="M7 18.6a12 12 0 0 1-1.6-6.3 6.6 6.6 0 0 1 13.2 0c0 1 0 2-.2 3" /><path d="M9.8 20.6a14 14 0 0 1-2.2-8.2 4.4 4.4 0 0 1 8.8 0c0 2.6-.4 5-1.2 7.3" />
      <path d="M12 12.2c0 3.2-.6 6.3-1.8 9.2" /><path d="M14.2 14.6c-.2 2.2-.7 4.3-1.6 6.2" />
    </svg>
  );
}
/** A sign-in way as a grey block with its mark at the left. */
export const WAY = "relative flex h-[56px] w-full items-center justify-center rounded-[8px] bg-[#f3f4f6] text-[15px] font-semibold text-[#17181b] transition-colors hover:bg-[#e6e6e6] disabled:cursor-wait";
export const WAY_MARK = "absolute left-5 top-1/2 flex -translate-y-1/2";
