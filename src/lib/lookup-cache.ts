// Keep only successful, non-account lookups in this tab or warm function instance.
// Entries are short-lived even for map searches. Never write locations to storage.
export function lookupCache<T>(limit: number, ttl = 10 * 60_000) {
  const entries = new Map<string, { value: T; expires: number }>();
  return {
    get(key: string) {
      const item = entries.get(key);
      if (!item) return;
      if (item.expires > Date.now()) return item.value;
      entries.delete(key);
    },
    set(key: string, value: T) {
      entries.delete(key);
      if (entries.size >= limit) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      entries.set(key, { value, expires: Date.now() + ttl });
    },
  };
}
