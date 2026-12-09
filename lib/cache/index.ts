/**
 * Unified Cache Layer
 * Uses Redis when REDIS_URL is set (shared across Vercel instances), else in-memory.
 */

import memoryCache, {
  getCached as getCachedMemory,
  getCachedWhen as getCachedWhenMemory,
  CACHE_TTL,
} from './memory-cache';
import { getSharedRedis, noteRedisError } from './redis-client';

export { CACHE_TTL };

function getRedisClient() {
  return getSharedRedis();
}

/** Write cache without fetching. Skips if a value is already present. */
export async function setCachedIfAbsent<T>(
  key: string,
  data: T,
  ttl: number = CACHE_TTL.ANIME_INFO
): Promise<void> {
  if (memoryCache.get(key) !== null) return;

  const redis = getRedisClient();
  if (redis) {
    try {
      const exists = await redis.exists(key);
      if (exists) return;
      await redis.setex(key, Math.floor(ttl / 1000), JSON.stringify(data));
    } catch (err) {
      noteRedisError(err);
    }
  }

  memoryCache.set(key, data, ttl);
}

/**
 * Get or fetch with caching.
 * Uses Redis when REDIS_URL is set, otherwise in-memory (per instance).
 */
export async function getCached<T>(
  key: string,
  fetchFn: () => Promise<T>,
  ttl: number = CACHE_TTL.ANIME_INFO
): Promise<T> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const cached = await redis.get(key);
      if (cached) {
        return JSON.parse(cached) as T;
      }
    } catch (err) {
      noteRedisError(err);
    }
  }

  const data = await getCachedMemory(key, fetchFn, ttl);

  if (redis) {
    try {
      const ttlSeconds = Math.floor(ttl / 1000);
      await redis.setex(key, ttlSeconds, JSON.stringify(data));
    } catch (err) {
      noteRedisError(err);
    }
  }

  return data;
}

/**
 * Cache only when shouldCache(data) is true.
 * Empty/failed results can use a short emptyTtl so we retry soon.
 */
export async function getCachedWhen<T>(
  key: string,
  fetchFn: () => Promise<T>,
  ttl: number,
  shouldCache: (data: T) => boolean,
  emptyTtl?: number
): Promise<T> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const cached = await redis.get(key);
      if (cached) {
        const parsed = JSON.parse(cached) as T;
        if (shouldCache(parsed)) return parsed;
        redis.del(key).catch(() => {});
      }
    } catch (err) {
      noteRedisError(err);
    }
  }

  const data = await getCachedWhenMemory(key, fetchFn, ttl, shouldCache, emptyTtl);

  if (redis) {
    try {
      const useTtl = shouldCache(data) ? ttl : emptyTtl;
      if (useTtl && useTtl > 0) {
        await redis.setex(key, Math.floor(useTtl / 1000), JSON.stringify(data));
      }
    } catch (err) {
      noteRedisError(err);
    }
  }

  return data;
}

export { invalidateCache } from './memory-cache';
export { saveStaleCache, getStaleCache, STALE_TTL_MS } from './stale-cache';
export { default as memoryCache } from './memory-cache';

/**
 * Delete a cache key from both memory and Redis (when used).
 * Use when cached data may be stale (e.g. new episodes available).
 */
export function deleteCacheKey(key: string): void {
  memoryCache.delete(key);
  const redis = getRedisClient();
  if (redis) {
    redis.del(key).catch(() => {});
  }
}

/**
 * Check if Redis is configured and reachable.
 */
export async function isRedisAvailable(): Promise<boolean> {
  const redis = getRedisClient();
  if (!redis) return false;
  try {
    await redis.ping();
    return true;
  } catch {
    return false;
  }
}
