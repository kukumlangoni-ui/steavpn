import { useState, useEffect, useMemo, useCallback } from "react";
import {
  WEBSITE_CATEGORIES,
  DEVELOPER_SUBCATEGORIES,
  getCategoryIcon,
  getCategoryId,
  canonicalCategoryFrom,
  getCategoryIconAndDescription,
  CATEGORY_ORDER
} from "../data/websiteCategories.js";
import {
  getWebsiteCountForCategory,
  getWebsiteCountForSubcategory,
  sortWebsiteCategories,
  normalizeCategorySlugForOrder
} from "../constants/categoryOrder.js";

function numericSortOrder(value, fallback = 999) {
  if (value === "" || value === null || value === undefined) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

/**
 * useWebsiteCategories
 * Single source of truth for all website categories across the STEA ecosystem.
 * Merges:
 * 1. Firestore `website_solution_categories`
 * 2. Built-in defaults `WEBSITE_CATEGORIES`
 * 3. Discovered categories from published websites
 *
 * @param {Array} websites - Raw website documents (e.g. from useWebsitesData) to discover categories from.
 */
export function useWebsiteCategories(websites = []) {
  // Published websites filter
  const publishedWebsites = useMemo(() => {
    return (websites || []).filter(site => {
      const status = String(site.status || "published").toLowerCase().trim();
      return (status === "published" || !site.status) && site.deleted !== true && site.active !== false;
    });
  }, [websites]);

  // 2. Developer Subcategories with real counts
  const developerSubcategories = useMemo(() => {
    return DEVELOPER_SUBCATEGORIES.map((sub, index) => {
      const count = getWebsiteCountForSubcategory(sub.id, publishedWebsites);
      return {
        ...sub,
        count,
        websiteCount: count,
        slug: sub.id,
        name: sub.label,
        sortOrder: index + 1
      };
    });
  }, [publishedWebsites]);

  // 3. Merge all sources for main categories
  const mergedCategories = useMemo(() => {
    const byId = new Map();

    // Helper to shape and merge category
    const addCategory = (raw, source) => {
      const canonical = canonicalCategoryFrom(raw.name || raw.slug || raw.id || raw.title);
      if (!canonical.id) return;
      
      const normalizedStatus = String(raw.status || "active").toLowerCase().trim();
      const isDeleted = normalizedStatus === "deleted" || raw.deleted === true;
      const isInactive = raw.isActive === false || normalizedStatus === "inactive";
      const status = isDeleted ? "deleted" : (isInactive ? "inactive" : "active");

      const existing = byId.get(canonical.id);
      const fallbackMeta = getCategoryIconAndDescription(canonical.label);
      const nextActive = status === "active";
      const fallbackIndex = CATEGORY_ORDER.indexOf(canonical.id);
      const fallbackOrder = fallbackIndex === -1 ? 999 : fallbackIndex + 1;

      const newCat = {
        ...existing,
        ...raw,
        id: existing?.id || raw.id || canonical.id,
        categoryId: canonical.id,
        name: canonical.label,
        slug: canonical.id,
        icon: String(raw.icon || raw.emoji || raw.categoryIcon || existing?.icon || fallbackMeta.icon || getCategoryIcon(canonical.label)).trim(),
        description: String(raw.description || existing?.description || fallbackMeta.description || "").trim(),
        status: source === "firestore" ? status : (existing?.status || (nextActive ? "active" : status)),
        sortOrder: numericSortOrder(raw.sortOrder, fallbackOrder),
        source: existing ? `${existing.source},${source}` : source,
        builtIn: existing?.builtIn || source === "builtin",
      };

      byId.set(canonical.id, newCat);
    };

    // A. Built-in (18 canonical categories)
    WEBSITE_CATEGORIES.forEach(cat => addCategory({ ...cat, name: cat.label }, "builtin"));

    // B. Firestore

    // C. Discovered from websites
    publishedWebsites.forEach(site => {
      const categoryValue = site.categorySlug || site.category || site.categoryName || site.categoryId;
      if (categoryValue) {
        const canonical = canonicalCategoryFrom(categoryValue);
        if (canonical.id && !byId.has(canonical.id)) {
          addCategory({ name: canonical.label, slug: canonical.id }, "discovered");
        }
      }
    });

    // Final mapping with counts and visibility
    const mapped = Array.from(byId.values()).map(cat => {
      const count = getWebsiteCountForCategory(cat, publishedWebsites);
      const isVisible = cat.status === "active" || count > 0;
      return {
        ...cat,
        websiteCount: count,
        count,
        isVisible
      };
    });

    const dedupeMap = new Map();
    mapped.forEach((cat) => {
      const slug = normalizeCategorySlugForOrder(cat.slug || cat.id || cat.name);
      const existing = dedupeMap.get(slug);

      if (!existing) {
        dedupeMap.set(slug, { ...cat, slug });
      } else {
        dedupeMap.set(slug, {
          ...existing,
          ...cat,
          slug,
          websiteCount: Math.max(existing.websiteCount || 0, cat.websiteCount || 0),
          count: Math.max(existing.count || 0, cat.count || 0),
        });
      }
    });

    const dedupedCategories = Array.from(dedupeMap.values());
    return sortWebsiteCategories(dedupedCategories);

  }, [publishedWebsites]);

  return {
    categories: mergedCategories,
    developerSubcategories,
    loading: false,
    error: null,

  };
}
