'use client';

import { useCallback, useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import {
  Search,
  Sparkles,
  TrendingUp,
  ExternalLink,
  Star,
  Share2,
  Check,
  XCircle,
  Globe,
  Grid,
  Bot,
  Film,
  Trophy,
  BookOpen,
  Code,
  Tv,
  Music,
  Palette,
  GraduationCap,
  Gamepad2,
  Zap,
  DollarSign,
  BookMarked,
  Briefcase,
  Book,
  ShieldAlert,
  Cpu,
  ArrowRight,
  Download,
  UserCheck,
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import {
  WEBSITE_CATEGORIES,
  CATALOG_WEBSITES,
  type WebsiteItem,
  type WebsiteCategory,
} from '@/lib/websitesData';

const iconMap: Record<string, React.ReactNode> = {
  Bot: <Bot size={16} />,
  Film: <Film size={16} />,
  Trophy: <Trophy size={16} />,
  BookOpen: <BookOpen size={16} />,
  Code: <Code size={16} />,
  Tv: <Tv size={16} />,
  Music: <Music size={16} />,
  Palette: <Palette size={16} />,
  GraduationCap: <GraduationCap size={16} />,
  Gamepad2: <Gamepad2 size={16} />,
  Zap: <Zap size={16} />,
  DollarSign: <DollarSign size={16} />,
  BookMarked: <BookMarked size={16} />,
  Briefcase: <Briefcase size={16} />,
  Book: <Book size={16} />,
  ShieldAlert: <ShieldAlert size={16} />,
  Cpu: <Cpu size={16} />,
  Sparkles: <Sparkles size={16} />,
};

const ITEMS_PER_PAGE = 8;

export default function WebsitesPage() {
  const { t, locale } = useTranslation();
  const isZh = locale === 'zh-CN';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  // Load favorites from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('stea-website-favorites');
      if (saved) {
        setFavoriteIds(JSON.parse(saved));
      }
    } catch {
      // Storage unavailable
    }
  }, []);

  // Save favorites to localStorage
  const toggleFavorite = (id: string) => {
    setFavoriteIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      try {
        localStorage.setItem('stea-website-favorites', JSON.stringify(next));
      } catch {
        // Storage unavailable
      }
      return next;
    });
  };

  const handleShare = (site: WebsiteItem) => {
    try {
      navigator.clipboard.writeText(site.url);
      setCopiedId(site.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Copy fallback
    }
  };

  const format = (template: string | undefined, values: Record<string, string | number>, fallback: string) => {
    const source = template || fallback;
    return Object.entries(values).reduce(
      (text, [key, value]) => text.replaceAll(`{${key}}`, String(value)),
      source
    );
  };

  const normalizeSearch = useCallback(
    (value: string) => value.normalize('NFKC').toLocaleLowerCase(locale).trim(),
    [locale]
  );

  const websiteCount = CATALOG_WEBSITES.length;

  // Filter website items based on search query, category, and favorites
  const filteredWebsites = useMemo(() => {
    const query = normalizeSearch(searchQuery);

    return CATALOG_WEBSITES.filter((item) => {
      if (favoritesOnly && !favoriteIds.includes(item.id)) {
        return false;
      }

      if (selectedCategory !== 'all' && item.categoryId !== selectedCategory) {
        return false;
      }

      if (!query) return true;

      // Match brand name (e.g. GitHub, ChatGPT, Netflix)
      if (normalizeSearch(item.title).includes(query)) return true;

      // Match descriptions
      if (normalizeSearch(item.enDescription).includes(query)) return true;
      if (normalizeSearch(item.zhDescription).includes(query)) return true;

      // Match tags
      if (item.tags.some((tag) => normalizeSearch(tag).includes(query))) return true;

      // Match search keywords / aliases (including Chinese terms like 电影, 人工智能, 开发工具, 在线读书)
      if (item.keywords.some((kw) => normalizeSearch(kw).includes(query))) return true;

      return false;
    });
  }, [searchQuery, selectedCategory, favoritesOnly, favoriteIds, normalizeSearch]);

  // Reset pagination when filter or search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategory, favoritesOnly]);

  const totalPages = Math.ceil(filteredWebsites.length / ITEMS_PER_PAGE) || 1;
  const paginatedWebsites = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredWebsites.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredWebsites, currentPage]);

  const trendingWebsites = useMemo(() => {
    return CATALOG_WEBSITES.filter((item) => item.trending || item.popular).slice(0, 6);
  }, []);

  const getCategoryLabel = (cat: WebsiteCategory): string => {
    const keyParts = cat.translationKey.split('.');
    let translated: any = t;
    for (const part of keyParts) {
      if (translated && typeof translated === 'object' && part in translated) {
        translated = translated[part];
      } else {
        translated = null;
        break;
      }
    }
    return typeof translated === 'string'
      ? translated
      : isZh
      ? cat.defaultZhName
      : cat.defaultEnName;
  };

  return (
    <div className="min-h-screen bg-[#050713] text-white">
      {/* HERO SECTION */}
      <section className="relative isolate overflow-hidden border-b border-white/[0.08] bg-gradient-to-b from-[#080b1e] via-[#050713] to-[#050713] px-4 pb-12 pt-16 sm:px-6 lg:px-8 lg:pb-16 lg:pt-20">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background:
              'radial-gradient(800px 400px at 50% -10%, rgba(232,138,30,0.18), transparent 70%), radial-gradient(500px 300px at 80% 20%, rgba(239,68,68,0.08), transparent 60%)',
          }}
        />

        <div className="mx-auto max-w-5xl text-center">
          {/* Tagline Badge */}
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#E88A1E]/30 bg-[#E88A1E]/10 px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-[#E88A1E]">
            <Sparkles size={14} className="animate-pulse" />
            <span>STEA Sites</span>
          </div>

          {/* Hero Tagline */}
          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-6xl">
            {t.websites?.heroTagline ||
              (isZh ? '发现互联网真正有用的一面。' : 'The useful side of the internet.')}
          </h1>

          {/* Hero Subtitle */}
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-white/70 sm:text-lg sm:leading-8">
            {t.websites?.heroDescription ||
              (isZh
                ? '快速发现实用网站，精选整理、轻松搜索，一键直达。'
                : 'Fast discovery of useful websites. Curated, searchable, one click away.')}
          </p>

          {/* SEARCH BAR */}
          <div className="mx-auto mt-8 max-w-2xl">
            <form
              onSubmit={(e) => e.preventDefault()}
              className="relative flex items-center rounded-2xl border border-white/15 bg-white/[0.06] p-2 shadow-2xl backdrop-blur-xl transition-all focus-within:border-[#E88A1E] focus-within:ring-2 focus-within:ring-[#E88A1E]/30"
            >
              <Search size={20} className="ml-3 shrink-0 text-white/45" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={format(
                  t.websites?.searchPlaceholder ||
                  (isZh
                    ? '搜索 {count}+ 个网站、工具和分类...'
                    : 'Search {count}+ websites, tools, categories...'),
                  { count: websiteCount },
                  isZh
                    ? '搜索 {count}+ 个网站、工具和分类...'
                    : 'Search {count}+ websites, tools, categories...'
                )}
                className="w-full bg-transparent px-3 py-2 text-sm text-white placeholder-white/40 focus:outline-none sm:text-base"
                aria-label={t.websites?.searchButton || (isZh ? '搜索' : 'Search')}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="mr-2 text-white/40 hover:text-white"
                  aria-label={t.websites?.clearSearch || (isZh ? '清除搜索' : 'Clear search')}
                >
                  <XCircle size={18} />
                </button>
              )}
              <button
                type="submit"
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#E88A1E] px-5 py-2.5 text-sm font-bold text-white shadow-lg transition hover:bg-[#D07A16] shrink-0"
              >
                <span>{t.websites?.searchButton || (isZh ? '搜索' : 'Search')}</span>
              </button>
            </form>
          </div>

          {/* QUICK LINKS & FAVORITES FILTER */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-xs font-semibold sm:text-sm">
            <span className="text-white/50">
              {t.websites?.quickAccess || (isZh ? '快速访问常用应用' : 'Quick access to everyday apps')}:
            </span>
            {['ChatGPT', 'GitHub', 'Netflix', 'Canva', 'Spotify'].map((brand) => (
              <button
                key={brand}
                type="button"
                onClick={() => setSearchQuery(brand)}
                className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-white/80 transition hover:border-[#E88A1E]/40 hover:bg-white/[0.08] hover:text-white"
              >
                {brand}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setFavoritesOnly(!favoritesOnly)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1 transition ${
                favoritesOnly
                  ? 'border-[#E88A1E] bg-[#E88A1E]/20 text-[#E88A1E]'
                  : 'border-white/10 bg-white/[0.04] text-white/80 hover:bg-white/[0.08]'
              }`}
            >
              <Star size={14} className={favoritesOnly ? 'fill-[#E88A1E]' : ''} />
              <span>
                {t.websites?.favorites || (isZh ? '我的收藏' : 'Favorites')}
                {favoriteIds.length > 0 && ` (${favoriteIds.length})`}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* TRENDING SECTION */}
      {!searchQuery && selectedCategory === 'all' && !favoritesOnly && (
        <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E88A1E]/15 text-[#E88A1E]">
                <TrendingUp size={16} />
              </span>
              <h2 className="text-lg font-extrabold tracking-tight text-white sm:text-xl">
                {t.websites?.trending || (isZh ? '热门' : 'Trending')}
              </h2>
              <span className="text-xs text-white/50">
                · {t.websites?.popularOnInternet || (isZh ? '互联网热门' : 'Popular on the Internet')}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-6">
            {trendingWebsites.map((site) => (
              <a
                key={site.id}
                href={site.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col items-center rounded-2xl border border-white/10 bg-white/[0.035] p-3.5 text-center transition-all hover:-translate-y-1 hover:border-[#E88A1E]/40 hover:bg-white/[0.07] hover:shadow-xl"
              >
                <span className="mb-2 text-2xl">{site.icon || '🌐'}</span>
                <span className="text-xs font-bold text-white transition group-hover:text-[#E88A1E]">
                  {site.title}
                </span>
                <span className="mt-1 line-clamp-1 text-[10px] text-white/50">
                  {isZh ? site.zhDescription : site.enDescription}
                </span>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* MAIN CONTENT SECTION */}
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* CATEGORY CHIPS FILTER */}
        <div className="mb-8">
          <h2 className="mb-3 text-xs font-extrabold uppercase tracking-widest text-white/50">
            {t.websites?.browseByCategory || (isZh ? '按分类浏览' : 'Browse by Category')}
          </h2>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                selectedCategory === 'all'
                  ? 'border-[#E88A1E] bg-[#E88A1E] text-white shadow-lg'
                  : 'border-white/10 bg-white/[0.04] text-white/75 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Grid size={14} />
              <span>{t.websites?.allCategories || (isZh ? '全部分类' : 'All Categories')}</span>
            </button>

            {WEBSITE_CATEGORIES.map((cat) => {
              const active = selectedCategory === cat.id;
              const label = getCategoryLabel(cat);

              return (
                <button
                  type="button"
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    active
                      ? 'border-[#E88A1E] bg-[#E88A1E] text-white shadow-lg'
                      : 'border-white/10 bg-white/[0.04] text-white/75 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <span className="text-[#E88A1E] group-hover:text-white">
                    {iconMap[cat.iconName] || <Globe size={14} />}
                  </span>
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* RESULTS HEADER & COUNT */}
        <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-white/80">
              {format(
                t.websites?.resultsFound,
                {
                  count: filteredWebsites.length,
                  countLabel:
                    filteredWebsites.length === 1
                      ? t.websites?.siteSingular || 'site'
                      : t.websites?.sitePlural || 'sites',
                },
                isZh ? '找到 {count} 个网站' : '{count} {countLabel} found'
              )}
            </span>
            {searchQuery && (
              <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-white/70">
                “{searchQuery}”
              </span>
            )}
          </div>

          {(searchQuery || selectedCategory !== 'all' || favoritesOnly) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
                setFavoritesOnly(false);
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#E88A1E] hover:underline"
            >
              <XCircle size={14} />
              <span>{t.websites?.clearSearch || (isZh ? '清除搜索' : 'Clear search')}</span>
            </button>
          )}
        </div>

        {/* WEBSITE CARDS GRID */}
        {paginatedWebsites.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {paginatedWebsites.map((site) => {
              const isFav = favoriteIds.includes(site.id);
              const catObj = WEBSITE_CATEGORIES.find((c) => c.id === site.categoryId);
              const catLabel = catObj ? getCategoryLabel(catObj) : site.categoryId;

              return (
                <motion.div
                  key={site.id}
                  layout
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ duration: 0.2 }}
                  className="group relative flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.035] p-5 backdrop-blur-sm transition-all duration-200 hover:-translate-y-1 hover:border-[#E88A1E]/40 hover:bg-white/[0.06] hover:shadow-2xl"
                >
                  <div>
                    {/* Card Top: Emoji Icon, Category Badge & Favorite Button */}
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] text-2xl shadow-inner border border-white/10">
                          {site.icon || '🌐'}
                        </span>
                        <div>
                          {/* OFFICIAL BRAND TITLE — DO NOT TRANSLATE BRAND NAMES! */}
                          <h3 className="text-base font-extrabold text-white transition group-hover:text-[#E88A1E]">
                            {site.title}
                          </h3>
                          <span className="inline-block rounded-md bg-[#E88A1E]/15 px-2 py-0.5 text-[10px] font-bold text-[#E88A1E]">
                            {catLabel}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleFavorite(site.id)}
                        className="rounded-lg p-1.5 text-white/40 transition hover:bg-white/10 hover:text-[#E88A1E]"
                        title={format(
                          isFav ? t.websites?.removeFavorite : t.websites?.addFavorite,
                          { name: site.title },
                          isFav
                            ? isZh
                              ? '取消收藏 {name}'
                              : 'Remove {name} from favorites'
                            : isZh
                            ? '收藏 {name}'
                            : 'Add {name} to favorites'
                        )}
                        aria-label={format(
                          isFav ? t.websites?.removeFavorite : t.websites?.addFavorite,
                          { name: site.title },
                          isFav
                            ? isZh
                              ? '取消收藏 {name}'
                              : 'Remove {name} from favorites'
                            : isZh
                            ? '收藏 {name}'
                            : 'Add {name} to favorites'
                        )}
                      >
                        <Star size={16} className={isFav ? 'fill-[#E88A1E] text-[#E88A1E]' : ''} />
                      </button>
                    </div>

                    {/* Localized Description */}
                    <p className="mb-4 text-xs leading-relaxed text-white/70">
                      {isZh ? site.zhDescription : site.enDescription}
                    </p>

                    {/* Tags */}
                    <div className="mb-4 flex flex-wrap gap-1.5">
                      {site.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-white/[0.05] px-2 py-0.5 text-[10px] font-medium text-white/50"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Card Footer Actions */}
                  <div className="flex items-center gap-2 border-t border-white/[0.08] pt-3.5">
                    <a
                      href={site.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={format(
                        t.websites?.openExternal,
                        { name: site.title },
                        isZh ? '打开 {name}' : 'Open {name}'
                      )}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#E88A1E] px-3 py-2 text-xs font-bold text-white shadow-md transition hover:bg-[#D07A16]"
                    >
                      <span>{t.websites?.visitSite || (isZh ? '访问网站' : 'Visit Site')}</span>
                      <ExternalLink size={13} />
                    </a>

                    <button
                      type="button"
                      onClick={() => handleShare(site)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-white/75 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
                      title={t.websites?.share || (isZh ? '分享' : 'Share')}
                    >
                      {copiedId === site.id ? <Check size={14} className="text-green-400" /> : <Share2 size={14} />}
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        ) : (
          /* EMPTY STATE */
          <div className="my-12 rounded-3xl border border-white/10 bg-white/[0.02] p-12 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/[0.05] text-white/40">
              <Search size={32} />
            </div>
            <h3 className="text-lg font-bold text-white">
              {t.websites?.noResultsTitle || (isZh ? '未找到匹配网站' : 'No websites found')}
            </h3>
            <p className="mt-2 text-xs text-white/60">
              {t.websites?.noResultsDesc ||
                (isZh
                  ? '尝试搜索其他关键词，或按分类目录浏览。'
                  : 'Try searching for another keyword or browse categories.')}
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
                setFavoritesOnly(false);
              }}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#E88A1E] px-5 py-2.5 text-xs font-bold text-white shadow-lg transition hover:bg-[#D07A16]"
            >
              <span>{t.websites?.clearSearch || (isZh ? '清除搜索' : 'Clear search')}</span>
            </button>
          </div>
        )}

        {/* PAGINATION */}
        {totalPages > 1 && (
          <div className="mt-10 flex items-center justify-between border-t border-white/[0.08] pt-6">
            <button
              type="button"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
              className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-bold text-white transition hover:bg-white/[0.08] disabled:opacity-40"
            >
              {t.websites?.previous || (isZh ? '上一页' : 'Previous')}
            </button>

            <span className="text-xs font-semibold text-white/60">
              {(t.websites?.pageInfo || (isZh ? '第 {current} / {total} 页' : 'Page {current} of {total}'))
                .replace('{current}', String(currentPage))
                .replace('{total}', String(totalPages))}
            </span>

            <button
              type="button"
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
              className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-bold text-white transition hover:bg-white/[0.08] disabled:opacity-40"
            >
              {t.websites?.next || (isZh ? '下一页' : 'Next')}
            </button>
          </div>
        )}
      </section>

      {/* STEA ECOSYSTEM FOOTER BANNER */}
      <section className="border-t border-white/[0.08] bg-[#070a19] px-4 py-12 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl rounded-3xl border border-white/10 bg-gradient-to-r from-white/[0.03] to-white/[0.01] p-8 backdrop-blur-xl sm:p-10">
          <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
            <div>
              <span className="text-xs font-extrabold uppercase tracking-widest text-[#E88A1E]">
                {t.websites?.ecosystem || (isZh ? 'STEA 生态系统' : 'STEA Ecosystem')}
              </span>
              <h2 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">
                {t.websites?.ecosystemDescription ||
                  (isZh
                    ? '由 STEA 设计、开发并运营的数字产品。'
                    : 'Digital products designed, built and operated by STEA.')}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                href="/pricing"
                className="inline-flex items-center gap-2 rounded-xl bg-[#E88A1E] px-5 py-3 text-xs font-bold text-white shadow-lg transition hover:bg-[#D07A16]"
              >
                <UserCheck size={16} />
                <span>{t.websites?.becomeMember || (isZh ? '成为会员' : 'Become a Member')}</span>
              </Link>

              <Link
                href="/download"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-5 py-3 text-xs font-bold text-white transition hover:bg-white/[0.1]"
              >
                <Download size={16} />
                <span>{t.websites?.installApp || (isZh ? '安装应用' : 'Install App')}</span>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
