// The validator lives only as long as the mounted feed. No shared browser cache.
export function feedReader<T>(url: string, initialTag?: string) {
  let etag = initialTag ?? null;
  return async (signal?: AbortSignal, headers: Record<string, string> = {}): Promise<T | null> => {
    const response = await fetch(url, {
      signal, cache: "no-store", headers: etag ? { ...headers, "If-None-Match": etag } : headers,
    });
    if (response.status === 304 && etag) return null;
    if (!response.ok) throw new Error("Feed unavailable");
    const value: T = await response.json();
    if (!signal?.aborted) etag = response.headers.get("ETag");
    return value;
  };
}

export function pollVisible(
  refresh: (signal: AbortSignal) => Promise<void>,
  interval: number,
  idleInterval: number,
  section?: HTMLElement | null,
) {
  const controller = new AbortController();
  const { signal } = controller;
  let lastActivity = Date.now();
  let lastRefresh = lastActivity;
  let visible = !section || typeof IntersectionObserver === "undefined";
  let pending = false;
  let timer: number;

  function schedule() {
    window.clearTimeout(timer);
    if (signal.aborted || pending || !visible || document.hidden || !navigator.onLine) return;
    const now = Date.now();
    const delay = now - lastActivity >= 60_000 ? idleInterval : interval;
    timer = window.setTimeout(tick, Math.max(0, lastRefresh + delay - now));
  }

  async function tick() {
    if (document.hidden || !visible || !navigator.onLine || signal.aborted) return;
    pending = true;
    try {
      await refresh(signal);
    } finally {
      lastRefresh = Date.now();
      pending = false;
      schedule();
    }
  }

  function activity() {
    const idle = Date.now() - lastActivity >= 60_000;
    lastActivity = Date.now();
    if (idle) schedule();
  }

  function resume() {
    lastActivity = Date.now();
    schedule();
  }

  const observer = section && typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    resume();
  }) : null;
  if (section) observer?.observe(section);
  document.addEventListener("visibilitychange", resume, { signal });
  window.addEventListener("online", resume, { signal });
  window.addEventListener("offline", schedule, { signal });
  for (const event of ["pointerdown", "keydown", "scroll"]) {
    window.addEventListener(event, activity, { signal, passive: true });
  }
  schedule();
  return () => {
    controller.abort();
    observer?.disconnect();
    window.clearTimeout(timer);
  };
}
