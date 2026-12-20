// Inline SVG flags. Emoji flags render as tofu or letter pairs on many
// devices (notably Chinese Android ROMs), so we draw them ourselves.
import type { ReactNode } from 'react';

const STAR =
  'M0,-1 L0.2245,-0.309 L0.951,-0.309 L0.3633,0.118 L0.5878,0.809 L0,0.382 L-0.5878,0.809 L-0.3633,0.118 L-0.951,-0.309 L-0.2245,-0.309 Z';

const EU_STARS = Array.from({ length: 12 }, (_, i) => {
  const angle = ((i * 30 - 90) * Math.PI) / 180;
  return {
    cx: 12 + 6.4 * Math.cos(angle),
    cy: 12 + 6.4 * Math.sin(angle),
  };
});

const FLAGS: Record<string, ReactNode> = {
  SG: (
    <>
      <rect width="24" height="12" fill="#EF3340" />
      <rect y="12" width="24" height="12" fill="#FFFFFF" />
      <circle cx="5.4" cy="6" r="2.9" fill="#FFFFFF" />
      <circle cx="6.5" cy="5.8" r="2.55" fill="#EF3340" />
      <g fill="#FFFFFF">
        <path d={STAR} transform="translate(9.4 4.2) scale(0.62)" />
        <path d={STAR} transform="translate(11.1 5.4) scale(0.62)" />
        <path d={STAR} transform="translate(10.4 7.3) scale(0.62)" />
        <path d={STAR} transform="translate(8.4 7.3) scale(0.62)" />
        <path d={STAR} transform="translate(7.7 5.4) scale(0.62)" />
      </g>
    </>
  ),
  JP: (
    <>
      <rect width="24" height="24" fill="#FFFFFF" />
      <circle cx="12" cy="12" r="6.2" fill="#BC002D" />
    </>
  ),
  HK: (
    <>
      <rect width="24" height="24" fill="#DE2910" />
      <g fill="#FFFFFF">
        {[0, 72, 144, 216, 288].map((deg) => (
          <ellipse
            key={deg}
            cx="12"
            cy="7.5"
            rx="1.5"
            ry="2.7"
            transform={`rotate(${deg} 12 12)`}
          />
        ))}
        <circle cx="12" cy="12" r="1" />
      </g>
    </>
  ),
  TW: (
    <>
      <rect width="24" height="24" fill="#FE0000" />
      <rect width="12" height="12" fill="#000095" />
      <circle cx="6" cy="6" r="3.6" fill="#FFFFFF" />
      <circle cx="6" cy="6" r="2.6" fill="#000095" />
      <circle cx="6" cy="6" r="1.5" fill="#FFFFFF" />
    </>
  ),
  KR: (
    <>
      <rect width="24" height="24" fill="#FFFFFF" />
      <circle cx="12" cy="12" r="5" fill="#0047A0" />
      <path
        d="M12 7 a5 5 0 0 1 0 10 a2.5 2.5 0 0 1 0 -5 a2.5 2.5 0 0 0 0 -5 z"
        fill="#CD2E3A"
      />
      <g fill="#111111">
        <g transform="rotate(-45 4.7 4.85)">
          <rect x="2.9" y="3.5" width="3.6" height="0.6" />
          <rect x="2.9" y="4.55" width="3.6" height="0.6" />
          <rect x="2.9" y="5.6" width="3.6" height="0.6" />
        </g>
        <g transform="rotate(45 19.3 4.85)">
          <rect x="17.5" y="3.5" width="3.6" height="0.6" />
          <rect x="17.5" y="4.55" width="3.6" height="0.6" />
          <rect x="17.5" y="5.6" width="3.6" height="0.6" />
        </g>
        <g transform="rotate(45 4.7 19.15)">
          <rect x="2.9" y="17.8" width="3.6" height="0.6" />
          <rect x="2.9" y="18.85" width="3.6" height="0.6" />
          <rect x="2.9" y="19.9" width="3.6" height="0.6" />
        </g>
        <g transform="rotate(-45 19.3 19.15)">
          <rect x="17.5" y="17.8" width="3.6" height="0.6" />
          <rect x="17.5" y="18.85" width="3.6" height="0.6" />
          <rect x="17.5" y="19.9" width="3.6" height="0.6" />
        </g>
      </g>
    </>
  ),
  GB: (
    <>
      <rect width="24" height="24" fill="#012169" />
      <path d="M0 0 L24 24 M24 0 L0 24" stroke="#FFFFFF" strokeWidth="4.6" />
      <path d="M0 0 L24 24 M24 0 L0 24" stroke="#C8102E" strokeWidth="2.2" />
      <path d="M12 0 V24 M0 12 H24" stroke="#FFFFFF" strokeWidth="7" />
      <path d="M12 0 V24 M0 12 H24" stroke="#C8102E" strokeWidth="4" />
    </>
  ),
  DE: (
    <>
      <rect width="24" height="8" fill="#111111" />
      <rect y="8" width="24" height="8" fill="#DD0000" />
      <rect y="16" width="24" height="8" fill="#FFCE00" />
    </>
  ),
  US: (
    <>
      <rect width="24" height="24" fill="#FFFFFF" />
      <g fill="#B22234">
        {[0, 2, 4, 6, 8, 10, 12].map((i) => (
          <rect key={i} y={(i * 24) / 13} width="24" height={24 / 13} />
        ))}
      </g>
      <rect width="10.5" height={(24 / 13) * 7} fill="#3C3B6E" />
      <g fill="#FFFFFF">
        {[2.6, 6, 9.4].map((y) => (
          <g key={y}>
            <circle cx="2.2" cy={y} r="0.55" />
            <circle cx="5.2" cy={y} r="0.55" />
            <circle cx="8.2" cy={y} r="0.55" />
          </g>
        ))}
      </g>
    </>
  ),
  CN: (
    <>
      <rect width="24" height="24" fill="#DE2910" />
      <g fill="#FFDE00">
        <path d={STAR} transform="translate(5 5) scale(2.7)" />
        <path d={STAR} transform="translate(10.2 2.4) scale(0.95)" />
        <path d={STAR} transform="translate(12.2 4.1) scale(0.95)" />
        <path d={STAR} transform="translate(12.4 6.7) scale(0.95)" />
        <path d={STAR} transform="translate(10.5 8.5) scale(0.95)" />
      </g>
    </>
  ),
  EU: (
    <>
      <rect width="24" height="24" fill="#003399" />
      <g fill="#FFCC00">
        {EU_STARS.map((s, i) => (
          <circle key={i} cx={s.cx} cy={s.cy} r="0.85" />
        ))}
      </g>
    </>
  ),
  GLOBE: (
    <>
      <rect width="24" height="24" fill="#0C4A6E" />
      <g stroke="#E0F2FE" strokeWidth="1.1" fill="none">
        <circle cx="12" cy="12" r="8.2" />
        <ellipse cx="12" cy="12" rx="3.6" ry="8.2" />
        <path d="M3.8 12 H20.2 M5.4 7.5 H18.6 M5.4 16.5 H18.6" />
      </g>
    </>
  ),
};

interface FlagProps {
  code: string;
  className?: string;
}

export default function Flag({ code, className = 'h-6 w-6' }: FlagProps) {
  return (
    <span
      aria-hidden
      className={`inline-block shrink-0 overflow-hidden rounded-full ring-1 ring-black/10 ${className}`}
    >
      <svg viewBox="0 0 24 24" className="h-full w-full" role="presentation">
        {FLAGS[code] ?? FLAGS.GLOBE}
      </svg>
    </span>
  );
}
