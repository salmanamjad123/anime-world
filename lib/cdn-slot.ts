/**
 * Cloudflare's cache rule stores each full URL for hours and ignores no-store.
 * A rotating slot keeps a cached body inside the lifetime the app actually wants.
 * HLS links die in about 5–8 minutes, so the slot stays well under that.
 */
export const CDN_SLOT_MS = 120_000;

export function cdnCacheSlot(now = Date.now(), windowMs = CDN_SLOT_MS): string {
  return String(Math.floor(now / windowMs));
}

export function searchResultCount(data: unknown): number {
  const payload = data as {
    data?: { Page?: { media?: unknown[] } };
    Page?: { media?: unknown[] };
  } | null;
  const media = payload?.data?.Page?.media ?? payload?.Page?.media;
  return Array.isArray(media) ? media.length : 0;
}

/** Ask the server again only when Cloudflare replayed an empty cached search. */
export async function fetchSearchRefreshingCachedEmpty<T>(
  url: string,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 25_000);
  const onAbort = () => controller.abort();
  options?.signal?.addEventListener('abort', onAbort);

  const load = async (target: string) => {
    const res = await fetch(target, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return { res, data: (await res.json()) as T };
  };

  try {
    const first = await load(url);
    const cacheStatus = first.res.headers.get('cf-cache-status');
    const cachedEmpty =
      searchResultCount(first.data) === 0 && (cacheStatus === 'HIT' || cacheStatus === 'STALE');
    if (!cachedEmpty) return first.data;
    const joiner = url.includes('?') ? '&' : '?';
    const second = await load(`${url}${joiner}fresh=${Date.now()}`);
    return second.data;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Request timed out — please try again');
    }
    throw error;
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener('abort', onAbort);
  }
}
