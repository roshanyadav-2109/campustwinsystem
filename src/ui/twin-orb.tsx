// Twin, the CampusTwin AI, as a small living cell (brand: peach glass membrane, golden and orange nuclei that
// try to divide and spring back). No eyes, no face, no outer glow. Motion stops for reduced-motion users.
export function TwinOrb({ size = 24 }: { size?: number }) {
  return (
    <svg className="ct-twin-orb" width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <defs>
        <radialGradient id="twin-mem" cx="38%" cy="32%" r="70%">
          <stop offset="0%" stopColor="#fff4ec" />
          <stop offset="55%" stopColor="#ffd2b4" />
          <stop offset="100%" stopColor="#ff9f6b" />
        </radialGradient>
        <radialGradient id="twin-n1" cx="40%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#ffd36a" /><stop offset="100%" stopColor="#f5a300" />
        </radialGradient>
        <radialGradient id="twin-n2" cx="40%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#ffb070" /><stop offset="100%" stopColor="#f2661c" />
        </radialGradient>
      </defs>
      <ellipse className="ct-twin-mem" cx="20" cy="20" rx="17" ry="17" fill="url(#twin-mem)" />
      <circle className="ct-twin-n1" cx="17" cy="20" r="6" fill="url(#twin-n1)" />
      <circle className="ct-twin-n2" cx="23" cy="20" r="5" fill="url(#twin-n2)" />
      <ellipse cx="14" cy="12" rx="5" ry="2.6" fill="#fff" opacity="0.55" transform="rotate(-28 14 12)" />
    </svg>
  );
}
