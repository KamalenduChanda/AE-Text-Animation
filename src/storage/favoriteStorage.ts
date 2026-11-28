const FAVORITES_KEY = 'motioncraft_favorite_styles_v1';

export function loadFavoriteStyleIds(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

export function saveFavoriteStyleIds(ids: string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const unique = Array.from(new Set(ids));
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(unique));
  } catch {
    // Ignore storage quota errors
  }
}

export function toggleFavoriteStyleId(ids: string[], styleId: string): string[] {
  const exists = ids.includes(styleId);
  const next = exists ? ids.filter((id) => id !== styleId) : [styleId, ...ids];
  saveFavoriteStyleIds(next);
  return next;
}
