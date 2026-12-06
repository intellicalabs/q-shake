/** Q/H mark. Same geometry as app/icon.svg. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" focusable="false">
      <rect x="2" y="2" width="60" height="60" fill="#0b0b0a" stroke="#55554d" strokeWidth="2" />
      <path d="M8 18h16v28H8z" stroke="#f0ede2" strokeWidth="4" />
      <path d="M16 39l7 7" stroke="#f0ede2" strokeWidth="4" strokeLinecap="square" />
      <path d="M31 48l6-32" stroke="#ff9f1a" strokeWidth="4" strokeLinecap="square" />
      <path d="M42 16v32M54 16v32M42 32h12" stroke="#f0ede2" strokeWidth="4" strokeLinecap="square" />
    </svg>
  );
}
