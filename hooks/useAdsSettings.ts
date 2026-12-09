'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  defaultAdPlacements,
  isPlacementVisible,
  type AdPlacementId,
  type AdPolicySettings,
} from '@/lib/ads-placements';
import { useUserStore } from '@/store/useUserStore';

export const ADS_SETTINGS_QUERY_KEY = ['site-settings', 'ads'] as const;

/** @deprecated use ADS_SETTINGS_QUERY_KEY */
export const ADS_ENABLED_QUERY_KEY = ADS_SETTINGS_QUERY_KEY;

const DEFAULT_SETTINGS: AdPolicySettings = {
  enabled: true,
  hideForLoggedInUsers: true,
  showAdFreeLoginBanner: false,
  placements: defaultAdPlacements(),
};

async function fetchAdsSettings(): Promise<AdPolicySettings> {
  const res = await fetch('/api/site-settings/ads', { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return DEFAULT_SETTINGS;
  return {
    enabled: data.enabled !== false,
    hideForLoggedInUsers: data.hideForLoggedInUsers !== false,
    showAdFreeLoginBanner: data.showAdFreeLoginBanner === true,
    placements: {
      ...DEFAULT_SETTINGS.placements,
      ...(data.placements && typeof data.placements === 'object'
        ? data.placements
        : {}),
    },
  };
}

export function useAdsSettings() {
  const query = useQuery({
    queryKey: ADS_SETTINGS_QUERY_KEY,
    queryFn: fetchAdsSettings,
    // Show ads on first paint; refresh policy in background.
    initialData: DEFAULT_SETTINGS,
    staleTime: 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });

  const settings = query.data ?? DEFAULT_SETTINGS;

  return {
    settings,
    isLoading: false,
    isFetching: query.isFetching,
  };
}

/**
 * Placement visibility for first-load impressions.
 * Guests see ads immediately (defaults). Do not block on auth/settings fetch.
 * Hide only when we know the user is logged in and policy says so.
 */
export function useAdPlacementVisible(placement: AdPlacementId) {
  const { settings } = useAdsSettings();
  const user = useUserStore((s) => s.user);
  const authLoading = useUserStore((s) => s.isLoading);

  const visible = useMemo(() => {
    // Still resolving auth → treat as guest (majority of traffic).
    const isLoggedIn = authLoading ? false : Boolean(user);
    return isPlacementVisible(settings, placement, {
      isLoggedIn,
      userAdsHidden: user?.adsHidden === true,
    });
  }, [settings, placement, user, authLoading]);

  return { visible, isLoading: false };
}

/**
 * Whether to reserve grid/header space for an ad.
 * Localhost always previews placeholders; production respects toggles immediately.
 */
export function useReserveAdSlot(placement: AdPlacementId, requested: boolean) {
  const { visible } = useAdPlacementVisible(placement);

  return useMemo(() => {
    if (!requested) return false;
    return visible;
  }, [requested, visible]);
}
