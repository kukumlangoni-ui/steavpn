import seedMovieSites from "../data/seedMovieSites.js";

function numericSortOrder(value, fallback = 999) {
  if (value === "" || value === null || value === undefined) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function websiteSortTime(site) {
  const value = site?.updatedAt || site?.createdAt || site?.lastCheckedAt;
  if (!value) return 0;
  if (value?.toDate) return value.toDate().getTime();
  if (typeof value === "number") return value;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function sortWebsitesByOrder(a, b) {
  const orderDiff = numericSortOrder(a?.sortOrder, numericSortOrder(a?.sort_order, numericSortOrder(a?.displayOrder)))
    - numericSortOrder(b?.sortOrder, numericSortOrder(b?.sort_order, numericSortOrder(b?.displayOrder)));
  if (orderDiff !== 0) return orderDiff;
  return websiteSortTime(b) - websiteSortTime(a);
}

const formattedSeedMovieSites = (Array.isArray(seedMovieSites) ? seedMovieSites : []).map((site, index) => {
  let domain = "";
  try {
    if (site.url) domain = new URL(site.url).hostname.replace(/^www\./, "");
  } catch {}
  const slug = String(site.name || `site-${index}`).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  return {
    id: `seed-movie-${index}-${slug}`,
    slug: slug,
    name: site.name,
    title: site.name,
    url: site.url,
    domain: domain,
    categoryId: "movies-tv-shows",
    categorySlug: "movies-tv-shows",
    category: "Movies & TV Shows",
    description: site.description || "",
    pricing: site.pricing || "Free",
    pricingType: site.pricingType || "free",
    sourceStatus: site.sourceStatus || "official",
    isTrusted: site.sourceStatus === "official" || site.sourceStatus === "verified" || index < 6,
    tags: site.tags || ["movies", "tv shows"],
    sortOrder: index + 1,
    views: Math.floor(1200 + index * 45),
    ...site,
  };
});

function buildInitialCatalog(sitesSnapshot = []) {
  const existingMap = new Map();
  if (Array.isArray(sitesSnapshot)) {
    sitesSnapshot.forEach((s) => {
      const key = (s.domain || s.url || s.name || s.id || "").toLowerCase();
      if (key) existingMap.set(key, s);
    });
  }
  formattedSeedMovieSites.forEach((seed) => {
    const key = (seed.domain || seed.url || seed.name || seed.id || "").toLowerCase();
    if (!existingMap.has(key)) {
      existingMap.set(key, seed);
    } else {
      const existing = existingMap.get(key);
      existingMap.set(key, { ...seed, ...existing });
    }
  });
  return Array.from(existingMap.values()).sort(sortWebsitesByOrder);
}

import snapshot from '../data/sitesCatalogSnapshot.json';

const websites = buildInitialCatalog(snapshot);
const pages = new Map();
const catalog = {
  websites, loading: false, error: null, catalogProgress: 100,
  triggerFetch() {}, cacheWebsite() {},
  getCategoryPageCache: (slug) => pages.get(slug),
  updateCategoryPageCache: (slug, page) => pages.set(slug, page),
  saveCategoryScroll: (slug, scrollY) => {
    if (pages.has(slug)) pages.get(slug).scrollY = scrollY;
  },
};
export function useWebsitesData() { return catalog; }
