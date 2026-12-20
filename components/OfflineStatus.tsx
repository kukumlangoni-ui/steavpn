'use client';

import {
  useEffect,
  useState,
} from 'react';

import {
  WifiOff,
  Wifi,
} from 'lucide-react';

import {
  useTranslation,
} from '@/lib/i18n/I18nProvider';

export default function OfflineStatus() {
  const { locale } = useTranslation();

  const [online, setOnline] =
    useState(true);

  const [showRecovered, setShowRecovered] =
    useState(false);

  useEffect(() => {
    setOnline(navigator.onLine);

    const handleOffline = () => {
      setOnline(false);
      setShowRecovered(false);
    };

    const handleOnline = () => {
      setOnline(true);
      setShowRecovered(true);

      window.setTimeout(() => {
        setShowRecovered(false);
      }, 2500);
    };

    window.addEventListener(
      'offline',
      handleOffline
    );

    window.addEventListener(
      'online',
      handleOnline
    );

    return () => {
      window.removeEventListener(
        'offline',
        handleOffline
      );

      window.removeEventListener(
        'online',
        handleOnline
      );
    };
  }, []);

  if (online && !showRecovered) {
    return null;
  }

  const message = online
    ? locale === 'zh-CN'
      ? '网络已恢复'
      : 'Back online'
    : locale === 'zh-CN'
      ? '离线模式 · 教程和已保存内容仍可使用'
      : 'Offline mode · Guides and saved content still work';

  return (
    <div
      className="
        fixed bottom-4 left-1/2 z-[9998]
        -translate-x-1/2
        px-4
        pointer-events-none
      "
    >
      <div
        className="
          flex items-center gap-2.5
          rounded-2xl
          border border-white/10
          bg-[#10131f]/95
          px-4 py-3
          text-sm font-semibold text-white
          shadow-2xl
          backdrop-blur-xl
        "
      >
        {online ? (
          <Wifi
            size={16}
            className="text-emerald-400"
          />
        ) : (
          <WifiOff
            size={16}
            className="text-[#f59a16]"
          />
        )}

        <span>{message}</span>
      </div>
    </div>
  );
}
