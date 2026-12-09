'use client';

import { useEffect, useState } from 'react';
import { isAdLocalHost } from '@/lib/ads';

export type AdMode = 'loading' | 'local' | 'live';

/**
 * Resolve immediately on the client so Hilltop scripts can inject on first paint.
 * Default `live` (production); switch to `local` only on localhost after mount.
 */
export function useAdMode(): AdMode {
  const [mode, setMode] = useState<AdMode>(() => {
    if (typeof window === 'undefined') return 'live';
    return isAdLocalHost() ? 'local' : 'live';
  });

  useEffect(() => {
    setMode(isAdLocalHost() ? 'local' : 'live');
  }, []);

  return mode;
}
