/**
 * AniList allows about 90 requests a minute for the whole app.
 * Per-instance counters wait inside the request and still overrun that limit
 * once many servers are running. This fails immediately and, after a 429,
 * stops calling AniList so pages can use cache.
 */

import { RATE_LIMITS } from '@/constants/api';
import { getSharedRedis, noteRedisError } from '@/lib/cache/redis-client';

const PAUSE_MS = 45_000;
const LOCAL_WINDOW_MS = 10_000;
const LOCAL_MAX = 12;
const GLOBAL_MAX_PER_MINUTE = Math.floor(RATE_LIMITS.ANILIST * 0.75); // 67

let pausedUntil = 0;
let localCount = 0;
let localWindowStart = 0;

/** Thrown instead of calling AniList. `response.status` matches a real 429. */
export class AnilistLimitError extends Error {
  response = { status: 429 as const, headers: {} as Record<string, string> };

  constructor(message = 'AniList rate limit — using cache') {
    super(message);
    this.name = 'AnilistLimitError';
  }
}

export function isAnilistPaused(): boolean {
  return Date.now() < pausedUntil;
}

/** Open the circuit. Logged once per pause, not once per failed request. */
export function noteAnilistLimited(): void {
  const now = Date.now();
  if (now < pausedUntil) return;
  pausedUntil = now + PAUSE_MS;
  console.warn(`[AniList] 429 — serving cache for ${PAUSE_MS / 1000}s`);
}

function takeLocalSlot(): boolean {
  const now = Date.now();
  if (now - localWindowStart >= LOCAL_WINDOW_MS) {
    localWindowStart = now;
    localCount = 0;
  }
  if (localCount >= LOCAL_MAX) return false;
  localCount++;
  return true;
}

/**
 * Call before each AniList request.
 * Throws AnilistLimitError when the site should use cache instead of waiting.
 */
export async function acquireAnilistSlot(): Promise<void> {
  if (isAnilistPaused() || !takeLocalSlot()) {
    throw new AnilistLimitError();
  }

  const redis = getSharedRedis();
  if (!redis) return;

  try {
    const bucket = Math.floor(Date.now() / 60_000);
    const n = await redis.incr(`anilist:rpm:${bucket}`);
    if (n === 1) {
      redis.expire(`anilist:rpm:${bucket}`, 70).catch(() => {});
    }
    if (typeof n === 'number' && n > GLOBAL_MAX_PER_MINUTE) {
      noteAnilistLimited();
      throw new AnilistLimitError();
    }
  } catch (err) {
    if (err instanceof AnilistLimitError) throw err;
    noteRedisError(err);
  }
}
