'use client';

import Link from 'next/link';

interface LogoProps {
  href?: string;
  size?: number;
  showText?: boolean;
  className?: string;
}

export default function Logo({
  href = '/',
  size = 34,
  showText = true,
  className = '',
}: LogoProps) {
  return (
    <Link
      href={href}
      aria-label="STEA VPN"
      className={`inline-flex min-w-0 items-center gap-2.5 ${className}`}
    >
      {/* STEA_VPN_NEW_OFFICIAL_LOGO */}
      <img
        src="/steavpnlogo-ui.png"
        alt="STEA VPN"
        width={size}
        height={size}
        loading="eager"
        decoding="async"
        draggable={false}
        className="shrink-0 rounded-[9px] object-contain"
        style={{
          width: `${size}px`,
          height: `${size}px`,
        }}
      />

      {showText && (
        <span className="flex items-center whitespace-nowrap text-[15px] font-extrabold tracking-[0.01em]">
          <span className="text-white">STEA</span>
          <span className="ml-1 text-[#E88A1E]">VPN</span>
        </span>
      )}
    </Link>
  );
}
