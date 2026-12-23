import SteaLogo from "./SteaGlobeMark.jsx";
import { useState, memo, useEffect } from "react";
import { Link } from "react-router-dom";
import { Download, Sun, Moon } from "lucide-react";
import { useSitesLanguage } from "../../i18n/index.js";
import { useSettings } from "../../contexts/SettingsContext.jsx";

const LOGO = "/stea-www-globe.png"; // Official STEA logo

function ThemeToggle() {
  const { theme, setTheme } = useSettings();
  // We need to know the rendered mode if it's 'system'
  const [isDark, setIsDark] = useState(true);

  useEffect(() => {
    if (theme === "light") setIsDark(false);
    else if (theme === "dark") setIsDark(true);
    else {
      setIsDark(
        !(
          window.matchMedia &&
          window.matchMedia("(prefers-color-scheme: light)").matches
        )
      );
    }
  }, [theme]);

  return (
    <button
      type="button"
      className={[
        "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
        "border border-slate-300 bg-slate-100 text-slate-600",
        "shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_4px_rgba(15,23,42,0.12)]",
        "dark:border-white/10 dark:bg-[#1C1C1E] dark:text-zinc-400",
        "dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_2px_4px_rgba(0,0,0,0.5)]",
        "transition-colors duration-200 hover:text-slate-900 dark:hover:text-white",
      ].join(" ")}
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label="Toggle theme"
      title="Toggle theme"
    >
      {isDark ? <Sun size={18} strokeWidth={2.2} /> : <Moon size={18} strokeWidth={2.2} />}
    </button>
  );
}

function SitesHeader({ user, onSignIn, onSignOut }) {
  const { t } = useSitesLanguage();

  return (
    <header
      role="banner"
      className={[
        /* fixed 64px bar — page content is offset by 64px in the page styles */
        "fixed inset-x-0 top-0 z-[1000] flex h-16 w-full items-center justify-between gap-3",
        "border-b border-slate-200/70 px-4 md:px-6",
        /* iOS glass */
        "bg-white/80 backdrop-blur-2xl",
        "dark:border-white/10 dark:bg-black/60",
        "shadow-[0_1px_0_rgba(15,23,42,0.04)] dark:shadow-[0_4px_30px_rgba(0,0,0,0.5)]",
        "transition-colors duration-300",
      ].join(" ")}
    >
      {/* ── Brand: 3D gold/black icon tile + wordmark ── */}
      <a
        href="/" target="_top"
        className="flex shrink-0 items-center gap-2.5 text-slate-900 no-underline dark:text-white"
        aria-label="Back to STEA VPN"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-[#111] shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_2px_6px_rgba(0,0,0,0.35)]">
          <SteaLogo size={24} className="h-6 w-6 text-[#F5A623]" />
        </span>
        <span className="text-[18px] font-bold tracking-tight">STEA</span>
      </a>

      {/* ── Actions: install (desktop) · theme · member. No language switcher. ── */}
      <div
        className="flex min-w-0 items-center gap-2 md:gap-3"
        aria-label={t("nav.headerActions", "Header actions")}
      >
        <ThemeToggle />
      </div>
    </header>
  );
}

export default memo(SitesHeader);
