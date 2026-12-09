'use client';

import { useEffect } from 'react';
import { HILLTOP_MULTITAG_SRC, injectHilltopScriptOnce } from '@/lib/ads';
import { useAdMode } from '@/hooks/useAdMode';
import { useAdsSettings } from '@/hooks/useAdsSettings';
import { useUserStore } from '@/store/useUserStore';

/**
 * Site-wide Hilltop MultiTag — inject once into document.body on first paint.
 * Does not depend on a React mount node (avoids remount / empty-slot races).
 */
export function HilltopMultitag() {
  const mode = useAdMode();
  const { settings } = useAdsSettings();
  const user = useUserStore((s) => s.user);
  const authLoading = useUserStore((s) => s.isLoading);

  const isLoggedIn = authLoading ? false : Boolean(user);
  const blocked =
    !settings.enabled ||
    user?.adsHidden === true ||
    (settings.hideForLoggedInUsers && isLoggedIn);

  const allowed =
    mode === 'live' && Boolean(HILLTOP_MULTITAG_SRC) && !blocked;

  useEffect(() => {
    if (!allowed || !HILLTOP_MULTITAG_SRC) return;
    injectHilltopScriptOnce(HILLTOP_MULTITAG_SRC);
  }, [allowed]);

  return null;
}
