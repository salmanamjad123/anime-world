/**
 * useAnime Hook
 * React Query hooks for anime data fetching
 */

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { Anime, AnimeSearchResult, AnimeFilters } from '@/types';
import { CACHE_DURATIONS } from '@/constants/api';
import { cdnCacheSlot, fetchSearchRefreshingCachedEmpty } from '@/lib/cdn-slot';
import { getPublicAnimeSegment } from '@/lib/seo/anime-path';

const CLIENT_FETCH_TIMEOUT_MS = 25_000;

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = CLIENT_FETCH_TIMEOUT_MS,
  init?: RequestInit
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Request failed (${response.status})`);
    }
    return response.json() as Promise<T>;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Request timed out — please try again');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Get trending anime
 */
export function useTrendingAnime(page = 1, perPage = 20, enabled = true) {
  return useQuery<AnimeSearchResult>({
    queryKey: ['trending-anime', page, perPage],
    queryFn: () =>
      fetchJsonWithTimeout<AnimeSearchResult>(
        `/api/anime?type=trending&page=${page}&perPage=${perPage}`
      ),
    enabled,
    staleTime: CACHE_DURATIONS.ANIME_LIST * 1000,
    placeholderData: (previous) => previous,
  });
}

/**
 * Get popular anime
 */
export function usePopularAnime(page = 1, perPage = 20, enabled = true) {
  return useQuery<AnimeSearchResult>({
    queryKey: ['popular-anime', page, perPage],
    queryFn: () =>
      fetchJsonWithTimeout<AnimeSearchResult>(
        `/api/anime?type=popular&page=${page}&perPage=${perPage}`
      ),
    enabled,
    staleTime: CACHE_DURATIONS.ANIME_LIST * 1000,
    placeholderData: (previous) => previous,
  });
}

/**
 * Get top rated anime
 */
export function useTopRatedAnime(page = 1, perPage = 20) {
  return useQuery<AnimeSearchResult>({
    queryKey: ['top-rated-anime', page, perPage],
    queryFn: () =>
      fetchJsonWithTimeout<AnimeSearchResult>(
        `/api/anime?type=top-rated&page=${page}&perPage=${perPage}`
      ),
    staleTime: CACHE_DURATIONS.ANIME_LIST * 1000,
    placeholderData: (previous) => previous,
  });
}

type AnimeDetailPayload = { data: { Media: Anime } };

function animeMatchesSegment(anime: Anime, segment: string): boolean {
  if (String(anime.id) === segment) return true;
  if (anime.slug && anime.slug === segment) return true;
  return getPublicAnimeSegment(String(anime.id), anime.slug) === segment;
}

function findAnimeInListCache(
  queryClient: QueryClient,
  segment: string
): Anime | undefined {
  for (const query of queryClient.getQueryCache().getAll()) {
    const media = (query.state.data as AnimeSearchResult | undefined)?.data?.Page?.media;
    if (!Array.isArray(media)) continue;
    const hit = media.find((item) => animeMatchesSegment(item, segment));
    if (hit) return hit;
  }
  return undefined;
}

function animeDetailKeys(anime: Anime): Array<readonly ['anime', string]> {
  const id = String(anime.id);
  const segment = getPublicAnimeSegment(id, anime.slug);
  return segment === id
    ? ([['anime', id]] as const)
    : ([['anime', segment], ['anime', id]] as const);
}

function isPartialAnimeDetail(anime: Anime): boolean {
  return !anime.description && !(anime.coverImage && 'extraLarge' in anime.coverImage);
}

/** Put search/card payload in the detail cache so the page paints immediately. */
export function seedAnimeDetail(queryClient: QueryClient, anime: Anime) {
  const payload: AnimeDetailPayload = { data: { Media: anime } };
  for (const key of animeDetailKeys(anime)) {
    const existing = queryClient.getQueryData<AnimeDetailPayload>(key);
    if (existing?.data?.Media?.description) continue;
    queryClient.setQueryData(key, payload);
    if (isPartialAnimeDetail(anime)) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  }
}

/** Warm the detail query on card hover so the first click is not a cold fetch. */
export function prefetchAnimeDetail(queryClient: QueryClient, anime: Anime) {
  seedAnimeDetail(queryClient, anime);
  const segment = getPublicAnimeSegment(String(anime.id), anime.slug);
  void queryClient.prefetchQuery({
    queryKey: ['anime', segment],
    queryFn: () =>
      fetchJsonWithTimeout<AnimeDetailPayload>(
        `/api/anime/${encodeURIComponent(segment)}`
      ),
    staleTime: isPartialAnimeDetail(anime) ? 0 : CACHE_DURATIONS.ANIME_DETAIL * 1000,
  });
}

/**
 * Get anime by ID
 */
export function useAnimeById(id: string | null) {
  const queryClient = useQueryClient();
  return useQuery<AnimeDetailPayload>({
    queryKey: ['anime', id],
    queryFn: () => {
      if (!id) throw new Error('Anime ID is required');
      return fetchJsonWithTimeout<AnimeDetailPayload>(
        `/api/anime/${encodeURIComponent(id)}`
      );
    },
    enabled: !!id,
    staleTime: (query) => {
      const media = query.state.data?.data?.Media;
      if (media && isPartialAnimeDetail(media)) return 0;
      return CACHE_DURATIONS.ANIME_DETAIL * 1000;
    },
    retry: 1,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 4000),
    placeholderData: () => {
      if (!id) return undefined;
      const fromList = findAnimeInListCache(queryClient, id);
      return fromList ? { data: { Media: fromList } } : undefined;
    },
  });
}

/**
 * Search anime with filters
 */
export function useSearchAnime(filters: AnimeFilters, page = 1, perPage = 20) {
  const searchParams = new URLSearchParams();

  if (filters.search) searchParams.set('search', filters.search.toLowerCase());
  searchParams.set('rev', '2');
  if (filters.genres?.length) searchParams.set('genres', filters.genres.join(','));
  if (filters.year) searchParams.set('year', filters.year.toString());
  if (filters.season) searchParams.set('season', filters.season);
  if (filters.format) searchParams.set('format', filters.format);
  if (filters.status) searchParams.set('status', filters.status);
  if (filters.sort) searchParams.set('sort', filters.sort);
  searchParams.set('page', page.toString());
  searchParams.set('perPage', perPage.toString());

  const queryString = searchParams.toString();

  return useQuery<AnimeSearchResult>({
    queryKey: ['search-anime', filters, page, perPage],
    queryFn: () => {
      const params = new URLSearchParams(queryString);
      params.set('slot', cdnCacheSlot());
      return fetchSearchRefreshingCachedEmpty<AnimeSearchResult>(`/api/search?${params}`, {
        timeoutMs: CLIENT_FETCH_TIMEOUT_MS,
      });
    },
    enabled: true,
    staleTime: CACHE_DURATIONS.ANIME_LIST * 1000,
    placeholderData: (previous) => previous,
  });
}

/**
 * Get anime by season
 */
export function useAnimeBySeason(season: string, year: number, page = 1, perPage = 20) {
  return useQuery<AnimeSearchResult>({
    queryKey: ['anime-season', season, year, page, perPage],
    queryFn: () =>
      fetchJsonWithTimeout<AnimeSearchResult>(
        `/api/anime?type=season&season=${season}&year=${year}&page=${page}&perPage=${perPage}`
      ),
    staleTime: CACHE_DURATIONS.ANIME_LIST * 1000,
    placeholderData: (previous) => previous,
  });
}
