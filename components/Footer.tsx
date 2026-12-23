'use client';
import LocalizedText from '@/components/i18n/LocalizedText';

import Link from 'next/link';

const ecosystemApps = [
  {
    name: 'steacode',
    icon: '/stea-apps/stea-code.png',
    href: 'https://steacode.com',
  },
  {
    name: 'Websites',
    icon: '/stea-apps/stea-sites.png',
    href: '/websites',
  },
];

export default function Footer() {
  return (
    <footer className="border-t border-white/[0.07] bg-[#050713] text-white">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">

        {/* STEA ECOSYSTEM */}
        <div className="border-b border-white/[0.07] pb-8">
          <div className="mb-4 flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-[#E88A1E] shadow-[0_0_12px_rgba(232,138,30,0.55)]" />
            <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/45">
              <LocalizedText en={"Built by STEA"} zh={"由 STEA 开发"} />
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
            {ecosystemApps.map((app) => (
              <a
                key={app.name}
                href={app.href}
                target={app.href.startsWith('/') ? undefined : '_blank'}
                rel="noopener noreferrer"
                className="group flex min-h-[46px] min-w-0 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.035] px-2.5 py-2 text-white/68 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#E88A1E]/30 hover:bg-white/[0.06] hover:text-white sm:min-w-[148px]"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center">
                  <img
                    src={app.icon}
                    alt=""
                    draggable={false}
                    className="h-full w-full object-contain"
                  />
                </span>

                <span className="min-w-0 flex-1 truncate text-[11px] font-bold sm:text-xs">
                  {app.name}
                </span>

                <span
                  aria-hidden="true"
                  className="text-[10px] text-white/25 transition group-hover:text-[#E88A1E]"
                >
                  {app.href.startsWith('/') ? '→' : '↗'}
                </span>
              </a>
            ))}
          </div>
        </div>

        {/* SIMPLE FOOTER BODY */}
        <div className="grid gap-8 py-8 md:grid-cols-[1.5fr_auto_auto] md:items-start">
          <div className="max-w-md">
            <div className="text-lg font-extrabold tracking-tight">
              <span className="text-white">STEA</span>
              <span className="ml-1 text-[#E88A1E]">VPN</span>
            </div>

            <p className="mt-3 max-w-sm text-sm leading-6 text-white/48">
              <LocalizedText en="Secure, private and reliable internet access powered by STEA." zh="由 STEA 提供支持的安全、私密且可靠的互联网访问。" />
            </p>
          </div>

          <nav
            className="flex flex-wrap gap-x-5 gap-y-3 text-sm font-semibold text-white/55 md:flex-col md:gap-3"
            aria-label="Footer navigation"
          >
            <Link href="/servers" className="transition hover:text-white">
              <LocalizedText en="Servers" zh="服务器" />
            </Link>
            <Link href="/vpn-for-china/" className="transition hover:text-white">
              <LocalizedText en={"VPN for China"} zh={"适用于中国的 VPN"} />
            </Link>
            <Link href="/pricing" className="transition hover:text-white">
              <LocalizedText en="Pricing" zh="套餐价格" />
            </Link>
            <Link href="/guide" className="transition hover:text-white">
              <LocalizedText en="Guide" zh="使用指南" />
            </Link>
            <Link href="/support" className="transition hover:text-white">
              <LocalizedText en="Support" zh="技术支持" />
            </Link>
          </nav>

          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-white/30">
              <LocalizedText en="Built by" zh="开发者" />
            </p>

            <a
              href="https://isayamasika.stea.africa"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-2 text-sm font-bold text-white/68 transition hover:text-[#E88A1E]"
            >
              Isaya Masika
              <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>

        {/* FOOTER END */}
        <div className="flex flex-col gap-3 border-t border-white/[0.07] pt-5 text-[11px] text-white/30 sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 STEA. <LocalizedText en="All rights reserved." zh="保留所有权利。" /></span>

          <div className="flex items-center gap-4">
            <Link href="/privacy" className="transition hover:text-white/60">
              <LocalizedText en="Privacy" zh="隐私政策" />
            </Link>

            <Link href="/terms" className="transition hover:text-white/60">
              <LocalizedText en="Terms" zh="服务条款" />
            </Link>
          </div>
        </div>

      </div>
    </footer>
  );
}
