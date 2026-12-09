/**
 * Shared Redis client.
 * Upstash rejects this token on the TCP port (WRONGPASS) and accepts it over
 * HTTP, so Upstash URLs use the REST API. Other hosts stay on a socket.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RedisClient = any;

const DOWN_MS = 15_000;
const HTTP_TIMEOUT_MS = 2_500;

let client: RedisClient | null = null;
let downUntil = 0;

function markRedisDown(message: string): void {
  if (Date.now() < downUntil) return;
  downUntil = Date.now() + DOWN_MS;
  console.warn(`[Redis] unavailable, using memory for ${DOWN_MS / 1000}s: ${message}`);
  const dying = client;
  client = null;
  try {
    dying?.removeAllListeners?.();
    dying?.disconnect?.();
  } catch {
    /* already closed */
  }
}

/** Call from cache helpers so a dead connection is dropped instead of reused. */
export function noteRedisError(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  markRedisDown(message);
}

function upstashRestClient(hostname: string, token: string): RedisClient {
  const endpoint = `https://${hostname}`;

  async function command(args: Array<string | number>): Promise<unknown> {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    const data = (await response.json().catch(() => ({}))) as { result?: unknown; error?: string };
    if (!response.ok || data.error) {
      throw new Error(data.error || `Upstash HTTP ${response.status}`);
    }
    return data.result;
  }

  return {
    status: 'ready',
    get: (key: string) => command(['GET', key]),
    setex: (key: string, seconds: number, value: string) => command(['SETEX', key, seconds, value]),
    del: (key: string) => command(['DEL', key]),
    exists: (key: string) => command(['EXISTS', key]),
    incr: (key: string) => command(['INCR', key]),
    expire: (key: string, seconds: number) => command(['EXPIRE', key, seconds]),
    ping: () => command(['PING']),
    set: (...args: Array<string | number>) => command(['SET', ...args]),
    disconnect() {},
    removeAllListeners() {},
  };
}

function socketClient(url: string): RedisClient {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Redis = require('ioredis').default;
  const socket = new Redis(url, {
    maxRetriesPerRequest: 1,
    connectTimeout: 1000,
    commandTimeout: 800,
    enableOfflineQueue: false,
    lazyConnect: true,
    retryStrategy(times: number) {
      if (times > 2) return null;
      return 200;
    },
  });
  socket.on('error', (err: Error) => {
    markRedisDown(err.message);
  });
  socket.connect().catch((err: Error) => {
    markRedisDown(err.message);
  });
  return socket;
}

export function getSharedRedis(): RedisClient | null {
  const url = process.env.REDIS_URL;
  if (!url) return null;
  if (Date.now() < downUntil) return null;

  if (client && (client.status === 'end' || client.status === 'close')) {
    try {
      client.removeAllListeners?.();
      client.disconnect?.();
    } catch {
      /* already closed */
    }
    client = null;
  }

  if (!client) {
    try {
      const parsed = new URL(url);
      if (parsed.hostname.endsWith('.upstash.io')) {
        client = upstashRestClient(parsed.hostname, decodeURIComponent(parsed.password));
      } else {
        client = socketClient(url);
      }
    } catch (err) {
      markRedisDown((err as Error).message);
      return null;
    }
  }

  if (client.status !== 'ready') return null;
  return client;
}
