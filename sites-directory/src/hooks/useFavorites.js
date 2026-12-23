import { useState } from 'react';
const key = 'stea-vpn-directory-favorites';
export function useFavorites() {
  const [favoriteIds, setFavoriteIds] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  });
  function toggleFavorite(site) {
    const next = favoriteIds.includes(site.id)
      ? favoriteIds.filter(id => id !== site.id)
      : [...favoriteIds, site.id];
    setFavoriteIds(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
  }
  return { favoriteIds, toggleFavorite, isFavorite: id => favoriteIds.includes(id) };
}
