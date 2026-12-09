'use client';

import { useEffect } from 'react';
import {
  HILLTOP_POPUNDER_SRC,
  canInjectPopunderScript,
  injectHilltopScriptOnce,
  markPopunderScriptInjected,
  trackPopunderClick,
} from '@/lib/ads';
import { useAdMode } from '@/hooks/useAdMode';
import { useAdPlacementVisible } from '@/hooks/useAdsSettings';
import { useUserStore } from '@/store/useUserStore';

/**
 * Site-wide Hilltop popunder:
 * 1) Injects the popunder script once per tab session into document.body.
 * 2) On first guest click outside home/admin, opens the direct URL (2h cooldown).
 */
export function HilltopPopunder() {
  const mode = useAdMode();
  const user = useUserStore((s) => s.user);
  const authLoading = useUserStore((s) => s.isLoading);
  const { visible } = useAdPlacementVisible('home_smartlink');

  const isGuest = authLoading ? true : !user;
  const enabled = visible && isGuest && mode === 'live';

  useEffect(() => {
    if (!enabled || !HILLTOP_POPUNDER_SRC) return;
    if (!canInjectPopunderScript()) return;
    if (injectHilltopScriptOnce(HILLTOP_POPUNDER_SRC)) {
      markPopunderScriptInjected();
    } else {
      // Already in DOM from a prior mount — still mark session.
      markPopunderScriptInjected();
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;

    const onClick = () => {
      const path = window.location.pathname;
      if (path === '/' || path.startsWith('/admin')) return;
      trackPopunderClick(true);
    };

    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [enabled]);

  return null;
}
