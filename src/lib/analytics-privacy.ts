// Keep private admin and request activity out of traffic counts and never send query strings
// (which may include chat IDs, sign-in errors, or other identifiers).
export function sanitizeAnalyticsEvent<T extends { url: string }>(event: T): T | null {
  try {
    const url = new URL(event.url);
    if (["/admin", "/requests"].some((path) => url.pathname === path || url.pathname.startsWith(path + "/"))) return null;
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.search = "";
    url.hash = "";
    return { ...event, url: url.toString() };
  } catch {
    return null;
  }
}
