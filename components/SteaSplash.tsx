'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';

/**
 * STEA VPN startup splash.
 *
 * Rules:
 * - Show only once per browser tab/session.
 * - Never block navigation between pages.
 * - Always has a hard timeout so the app can never remain stuck.
 * - Does not depend on window.load or another component firing an event.
 */

const SESSION_KEY = 'stea-vpn-splash-shown';

export default function SteaSplash() {
  const [visible, setVisible] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let alreadyShown = false;

    try {
      alreadyShown =
        window.sessionStorage.getItem(SESSION_KEY) === '1';
    } catch {
      // Storage unavailable — still allow normal startup.
    }

    if (alreadyShown) {
      setVisible(false);
      return;
    }

    setVisible(true);

    try {
      window.sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // Ignore storage failure.
    }

    // Begin fade quickly.
    const leaveTimer = window.setTimeout(() => {
      setLeaving(true);
    }, 650);

    // Hard fail-safe: splash MUST disappear.
    const removeTimer = window.setTimeout(() => {
      setVisible(false);
    }, 950);

    return () => {
      window.clearTimeout(leaveTimer);
      window.clearTimeout(removeTimer);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      data-stea-splash="true"
      className={[
        'fixed inset-0 z-[99999]',
        'flex items-center justify-center',
        'bg-[#050714]',
        'transition-opacity duration-300',
        leaving ? 'pointer-events-none opacity-0' : 'opacity-100',
      ].join(' ')}
    >
      <div className="flex flex-col items-center">
        <div
          className="
            flex h-[88px] w-[88px]
            items-center justify-center
            rounded-[24px]
            border border-white/15
            bg-white/[0.045]
            shadow-[0_0_55px_rgba(232,138,30,0.12)]
          "
        >
          <Image
            src="/steavpnlogo.png"
            alt=""
            width={62}
            height={62}
            priority
            className="h-[62px] w-[62px] object-contain"
          />
        </div>

        <div className="mt-5 h-[2px] w-[116px] overflow-hidden rounded-full bg-white/10">
          <div className="stea-splash-progress h-full bg-[#F59A16]" />
        </div>
      </div>

      <style jsx>{`
        .stea-splash-progress {
          width: 0%;
          animation: steaSplashProgress 0.75s ease-out forwards;
        }

        @keyframes steaSplashProgress {
          from {
            width: 0%;
          }

          to {
            width: 100%;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .stea-splash-progress {
            animation: none;
            width: 100%;
          }
        }
      `}</style>
    </div>
  );
}
