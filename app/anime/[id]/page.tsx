/**
 * Anime Detail Page
 * Shows anime information and episode list
 */

'use client';

import { useParams, useRouter } from 'next/navigation';
import { SafeImage } from '@/components/ui/SafeImage';
import { Header } from '@/components/layout/Header';
import { Button } from '@/components/ui/Button';
import { useAnimeById, useTrendingAnime, usePopularAnime } from '@/hooks/useAnime';
import { useEpisodes, useAnimeInfo } from '@/hooks/useEpisodes';
import { useWatchlistStore } from '@/store/useWatchlistStore';
import { useUserStore } from '@/store/useUserStore';
import { useAuthModalStore } from '@/store/useAuthModalStore';
import { setListItem as setListItemDb, removeFromWatchlist as removeFromWatchlistDb } from '@/lib/firebase/firestore';
import { AddToListDropdown } from '@/components/anime/AddToListDropdown';
import { getPreferredTitle, stripHtml, formatSeasonYear, getScoreColor, cn } from '@/lib/utils';
import { ROUTES } from '@/constants/routes';
import { isAniListNumericId } from '@/lib/seo/anime-path';
import { Play, Plus, Star, Calendar, Tv, ChevronDown, RefreshCw } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { RecommendedAnimeRow } from '@/components/anime/RecommendedAnimeRow';
import { AnimeSlugUrlSync } from '@/components/anime/AnimeSlugUrlSync';
import { AnimeSynopsisAd } from '@/components/ads/AnimeSynopsisAd';
import { AnimeSocialBar } from '@/components/ads/MangaSocialBar';
import { AnimeDetailSkeleton } from '@/components/anime/AnimeDetailSkeleton';

export default function AnimeDetailPage() {
  const params = useParams();
  const router = useRouter();
  const animeId = params.id as string;
  
  const [selectedLanguage, setSelectedLanguage] = useState<'sub' | 'dub'>('sub');
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>(animeId);
  const autoSelectedWatchableForId = useRef<string | null>(null);
  const [seasons, setSeasons] = useState<any[]>([]);
  const [movies, setMovies] = useState<any[]>([]);
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const [slowLoad, setSlowLoad] = useState(false);

  const {
    data: animeData,
    isLoading: isAnimeLoading,
    isFetching: isAnimeFetching,
    isError: isAnimeError,
    error: animeError,
    refetch: refetchAnime,
  } = useAnimeById(animeId);
  const animeReady = Boolean(animeData?.data?.Media);

  useEffect(() => {
    setSlowLoad(false);
    if (!isAnimeLoading && !isAnimeFetching) return;
    const timer = setTimeout(() => setSlowLoad(true), 8000);
    return () => clearTimeout(timer);
  }, [isAnimeLoading, isAnimeFetching, animeId]);
  const { data: trendingData, isLoading: isTrendingLoading } = useTrendingAnime(
    1,
    18,
    animeReady
  );
  const { data: popularData, isLoading: isPopularLoading } = usePopularAnime(
    1,
    18,
    animeReady
  );
  const {
    data: episodesData,
    isLoading: isEpisodesLoading,
    isError: isEpisodesError,
    refetch: refetchEpisodes,
  } = useEpisodes(animeReady ? selectedSeasonId : null, selectedLanguage === 'dub');
  const { data: animeInfo } = useAnimeInfo(animeReady ? selectedSeasonId : null);

  // Fetch seasons and movies
  useEffect(() => {
    async function fetchSeasons() {
      try {
        const response = await fetch(`/api/anime/${animeId}/seasons`);
        if (response.ok) {
          const data = await response.json();
          setSeasons([data.main, ...data.seasons]);
          setMovies(data.movies);
        } else {
          console.warn('📺 [Seasons] API failed:', response.status);
        }
      } catch (error) {
        console.error('📺 [Seasons] Failed to fetch:', error);
      }
    }

    if (animeId && animeReady) {
      fetchSeasons();
    }
  }, [animeId, animeReady]);
  
  const { addToList, removeFromList, getListStatus } = useWatchlistStore();
  const { user } = useUserStore();
  const { openAuthModal } = useAuthModalStore();

  const listStatus = getListStatus(animeId);
  
  const anime = animeData?.data?.Media;
  const episodes = episodesData?.episodes || [];
  const selectedIsCurrentAnime =
    !!anime?.id && String(selectedSeasonId) === String(anime.id);
  const isUnreleasedSeason =
    episodesData?.code === 'NOT_YET_RELEASED' ||
    (selectedIsCurrentAnime && anime?.status === 'NOT_YET_RELEASED');
  const releaseYear = anime?.startDate?.year;

  // URL may be a HiAnime slug while seasons use AniList ids — keep selection in sync
  useEffect(() => {
    autoSelectedWatchableForId.current = null;
    setSelectedSeasonId(animeId);
  }, [animeId]);

  useEffect(() => {
    if (!anime?.id) return;
    const resolved = String(anime.id);
    const isUnreleased = anime.status === 'NOT_YET_RELEASED';

    if (isUnreleased && seasons.length > 0 && autoSelectedWatchableForId.current !== resolved) {
      const watchable = seasons
        .filter((s) => Number(s.episodes) > 0 && String(s.id) !== resolved)
        .sort(
          (a, b) =>
            (b.seasonYear || 0) - (a.seasonYear || 0) ||
            (b.episodes || 0) - (a.episodes || 0)
        );
      if (watchable[0]) {
        autoSelectedWatchableForId.current = resolved;
        setSelectedSeasonId(String(watchable[0].id));
        return;
      }
    }

    if (seasons.length === 0 && movies.length === 0) {
      setSelectedSeasonId((prev) => (prev === animeId || prev === resolved ? resolved : prev));
      return;
    }

    setSelectedSeasonId((prev) => {
      const seasonIds = new Set(seasons.map((s) => String(s.id)));
      const movieIds = new Set(movies.map((m) => String(m.id)));
      const prevStr = String(prev);
      if (seasonIds.has(prevStr) || movieIds.has(prevStr)) return prevStr;
      if (seasonIds.has(resolved)) return resolved;
      const main = seasons.find((s) => s.relationType === 'MAIN') ?? seasons[0];
      if (main) return String(main.id);
      return prevStr;
    });
  }, [anime?.id, anime?.status, animeId, seasons, movies]);

  const trendingAnime = (trendingData?.data?.Page?.media || []).filter(
    (a: any) => String(a.id) !== String(animeId)
  );
  const popularAnimeFiltered = (popularData?.data?.Page?.media || []).filter(
    (a: any) => String(a.id) !== String(animeId)
  );
  if (isAnimeLoading && !anime) {
    return (
      <>
        <AnimeSocialBar />
        <AnimeDetailSkeleton slowLoad={slowLoad} onRetry={() => refetchAnime()} />
      </>
    );
  }

  if (isAnimeError && !anime) {
    return (
      <div className="min-h-screen bg-gray-900">
        <AnimeSocialBar />
        <Header />
        <div className="flex flex-col items-center justify-center h-[calc(100vh-4rem)] px-4 text-center">
          <h1 className="text-2xl font-bold text-white mb-2">Couldn&apos;t load anime</h1>
          <p className="text-gray-400 text-sm mb-6 max-w-md">
            {animeError instanceof Error
              ? animeError.message
              : 'The catalog API may be slow or rate-limited. Please try again.'}
          </p>
          <div className="flex gap-2">
            <Button variant="primary" size="sm" onClick={() => refetchAnime()} className="gap-2">
              <RefreshCw className="w-4 h-4" />
              Retry
            </Button>
            <Button variant="ghost" size="sm" onClick={() => router.push('/')}>
              Go Home
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!anime) {
    return (
      <div className="min-h-screen bg-gray-900">
        <AnimeSocialBar />
        <Header />
        <div className="flex items-center justify-center h-[calc(100vh-4rem)]">
          <div className="text-center">
            <h1 className="text-2xl font-bold text-white mb-2">Anime not found</h1>
            <Button onClick={() => router.push('/')}>Go Home</Button>
          </div>
        </div>
      </div>
    );
  }

  const title = getPreferredTitle(anime.title);
  const description = anime.description ? stripHtml(anime.description) : 'No description available.';
  const coverSrc = anime.coverImage?.extraLarge || anime.coverImage?.large || '';
  const bannerSrc = anime.bannerImage || coverSrc;
  const hasWideBanner = Boolean(anime.bannerImage);

  const handleListSelect = async (status: 'watching' | 'on-hold' | 'plan-to-watch' | 'dropped' | 'completed') => {
    addToList(animeId, title, anime.coverImage.large, status, anime.slug);
    if (user?.uid) {
      try {
        await setListItemDb(user.uid, animeId, title, anime.coverImage.large, status);
      } catch (err) {
        console.error('[list] Failed to sync to cloud:', err);
      }
    }
  };

  const handleListRemove = async () => {
    removeFromList(animeId);
    if (user?.uid) {
      try {
        await removeFromWatchlistDb(user.uid, animeId);
      } catch (err) {
        console.error('[list] Failed to remove from cloud:', err);
      }
    }
  };

  const watchHref = (episodeId: string, animeWatchId: string) => {
    const path = ROUTES.WATCH(animeWatchId, episodeId);
    return selectedLanguage === 'dub' ? `${path}?audio=dub` : path;
  };

  const handlePlayFirst = () => {
    if (episodes.length > 0 && anime?.id != null) {
      router.push(watchHref(episodes[0].id, String(anime.id)));
    }
  };

  // AniList season.episodes for badges — selected season uses the live /api/episodes list.
  const selectedEpisodeCount =
    !isEpisodesLoading && !isEpisodesError ? episodes.length : null;

  return (
    <div className="min-h-screen bg-gray-900">
      <AnimeSocialBar />
      <AnimeSlugUrlSync slug={anime.slug} />
      <Header />

      {/* Hero: poster + title stay in one block so they never overlap seasons */}
      <div className="anime-detail-hero relative w-full">
        {bannerSrc && (
          <div className="absolute inset-0 overflow-hidden">
            <SafeImage
              src={bannerSrc}
              alt=""
              fill
              className={cn(
                'object-cover',
                hasWideBanner ? 'opacity-35' : 'opacity-20 blur-sm scale-110'
              )}
              priority
            />
            <div className="absolute inset-0 bg-gradient-to-t from-gray-900 via-gray-900/75 to-gray-900/50" />
          </div>
        )}

        <div className="relative container mx-auto px-4 pt-6 pb-6 md:pt-8 md:pb-8">
          <div className="flex flex-col md:flex-row gap-5 md:gap-8 w-full max-w-6xl items-center md:items-start">
            <div className="shrink-0 w-40 mx-auto md:mx-0 md:w-48">
              <div className="relative aspect-[2/3] rounded-lg overflow-hidden shadow-2xl ring-1 ring-white/10">
                <SafeImage
                  src={coverSrc}
                  alt={title}
                  fill
                  className="object-cover"
                  priority
                />
              </div>
            </div>

            <div className="flex-1 w-full text-center md:text-left">
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-white mb-2">{title}</h1>
              {anime.title.native && (
                <p className="text-gray-400 mb-3 md:mb-4 text-sm sm:text-base">{anime.title.native}</p>
              )}

              {/* Meta Info */}
              <div className="flex flex-wrap justify-center md:justify-start gap-4 mb-3 md:mb-4 text-sm">
                {anime.averageScore && (
                  <div className="flex items-center gap-1">
                    <Star className={`w-4 h-4 fill-current ${getScoreColor(anime.averageScore)}`} />
                    <span className="text-white">{(anime.averageScore / 10).toFixed(1)}</span>
                  </div>
                )}
                {anime.format && (
                  <div className="flex items-center gap-1">
                    <Tv className="w-4 h-4 text-gray-400" />
                    <span className="text-gray-300">{anime.format}</span>
                  </div>
                )}
                {(anime.season || anime.seasonYear) && (
                  <div className="flex items-center gap-1">
                    <Calendar className="w-4 h-4 text-gray-400" />
                    <span className="text-gray-300">{formatSeasonYear(anime.season, anime.seasonYear)}</span>
                  </div>
                )}
                {/* Show episode count when we've fetched for selected season */}
                {selectedEpisodeCount != null && selectedEpisodeCount > 0 && (
                  <span className="text-gray-300">{selectedEpisodeCount} Episodes</span>
                )}
                {isUnreleasedSeason && (
                  <span className="text-amber-400">
                    Not yet released{releaseYear ? ` (${releaseYear})` : ''}
                  </span>
                )}
              </div>

              {/* Genres */}
              {anime.genres && anime.genres.length > 0 && (
                <div className="flex flex-wrap justify-center md:justify-start gap-2 mb-6">
                  {anime.genres.map((genre) => (
                    <span
                      key={genre}
                      className="px-3 py-1 rounded-full bg-blue-600/20 text-blue-400 text-sm border border-blue-600/30"
                    >
                      {genre}
                    </span>
                  ))}
                </div>
              )}

              {/* Action Buttons: stack on mobile, row on sm+ - show loading until episodes ready */}
              <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 sm:items-stretch">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={handlePlayFirst}
                  disabled={isEpisodesLoading || episodes.length === 0}
                  isLoading={isEpisodesLoading}
                  loadingVariant="skeleton"
                  className="w-full sm:w-auto"
                >
                  <Play className="w-5 h-5 mr-2" />
                  Play Now
                </Button>
                {user ? (
                  <AddToListDropdown
                    currentStatus={listStatus}
                    onSelect={handleListSelect}
                    onRemove={handleListRemove}
                    size="lg"
                    className="w-full sm:w-auto"
                    disabled={isEpisodesLoading}
                    loading={isEpisodesLoading}
                  />
                ) : (
                  <button
                    type="button"
                    disabled={isEpisodesLoading}
                    onClick={() => openAuthModal()}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 text-lg font-medium rounded-lg bg-gray-600 border border-gray-500 hover:bg-gray-500 hover:border-gray-400 text-white transition-colors w-full sm:w-auto disabled:opacity-50 disabled:cursor-not-allowed min-h-[52px]"
                  >
                    {isEpisodesLoading ? (
                      <span className="inline-block h-5 w-28 bg-white/30 rounded animate-pulse" aria-hidden />
                    ) : (
                      <>
                        <Plus className="w-5 h-5 shrink-0" />
                        Add to List
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Description and Episodes */}
      <div className="container mx-auto px-4 pb-5 mt-6 md:mt-10 md:pb-12">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 md:gap-8">
          {/* Main Content: Episodes first so users don't need to scroll */}
          <div className="lg:col-span-2">
            {/* Season/Movie Selector */}
            {(seasons.length >= 1 || movies.length > 0) && (
              <div className="bg-gray-800/50 rounded-lg p-6 mb-6">
                <h3 className="text-lg font-bold text-white mb-4">Select Season or Movie</h3>
                
                {/* Seasons - show main series even when alone (e.g. One Piece 1000+ eps); also PARENT when viewing a movie */}
                {seasons.length >= 1 && (
                  <div className="mb-4">
                    <p className="text-sm text-gray-400 mb-2">Seasons</p>
                    <div className="flex flex-wrap gap-2">
                      {seasons.map((season, index) => {
                        const isSelected = String(selectedSeasonId) === String(season.id);
                        const displayCount = isSelected
                          ? selectedEpisodeCount
                          : typeof season.episodes === 'number'
                            ? season.episodes
                            : null;
                        return (
                          <Button
                            key={season.id}
                            variant={isSelected ? 'primary' : 'ghost'}
                            size="sm"
                            onClick={() => setSelectedSeasonId(season.id)}
                          >
                            {season.title || (season.relationType === 'MAIN' ? 'Season 1' : `Season ${index + 1}`)}
                            {displayCount != null && displayCount > 0 && ` (${displayCount} eps)`}
                          </Button>
                        );
                      })}
                    </div>
                    {anime.status === 'NOT_YET_RELEASED' &&
                      String(selectedSeasonId) !== String(anime.id) && (
                        <p className="text-amber-400/90 text-xs mt-3">
                          This season is not out yet
                          {releaseYear ? ` (${releaseYear})` : ''}. Showing the latest season with
                          episodes.
                        </p>
                      )}
                  </div>
                )}

                {/* Movies */}
                {movies.length > 0 && (
                  <div>
                    <p className="text-sm text-gray-400 mb-2">Movies</p>
                    <div className="flex flex-wrap gap-2">
                      {movies.map((movie) => (
                        <Button
                          key={movie.id}
                          variant={String(selectedSeasonId) === String(movie.id) ? 'primary' : 'ghost'}
                          size="sm"
                          onClick={() => setSelectedSeasonId(movie.id)}
                        >
                          {movie.title}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Episodes */}
            <div className="bg-gray-800/50 rounded-lg p-4 md:p-6">
              <div className="flex items-center justify-between mb-4 md:mb-6">
                <h2 className="text-xl md:text-2xl font-bold text-white">
                  Episodes
                  {seasons.find((s) => String(s.id) === String(selectedSeasonId))?.relationType !==
                    'MAIN' &&
                    ` - ${seasons.find((s) => String(s.id) === String(selectedSeasonId))?.title || 'Season'}`}
                </h2>
                
                {/* Sub/Dub Toggle */}
                {animeInfo && (animeInfo.hasSub || animeInfo.hasDub) && (
                  <div className="flex gap-2">
                    {animeInfo.hasSub && (
                      <Button
                        variant={selectedLanguage === 'sub' ? 'primary' : 'ghost'}
                        size="sm"
                        onClick={() => setSelectedLanguage('sub')}
                      >
                        Sub
                      </Button>
                    )}
                    {animeInfo.hasDub && (
                      <Button
                        variant={selectedLanguage === 'dub' ? 'primary' : 'ghost'}
                        size="sm"
                        onClick={() => setSelectedLanguage('dub')}
                      >
                        Dub
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {isEpisodesError ? (
                <div className="text-center py-12">
                  <p className="text-amber-400 font-medium mb-2">
                    Streaming server is temporarily unavailable
                  </p>
                  <p className="text-gray-400 text-sm mb-4">
                    Please try again later. Episodes will load when the server is back online.
                  </p>
                  <Button variant="secondary" size="sm" onClick={() => refetchEpisodes()}>
                    Retry
                  </Button>
                </div>
              ) : isEpisodesLoading ? (
                <div className="flex justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-blue-500" />
                </div>
              ) : episodes.length > 0 ? (
                <div className="max-h-[60vh] overflow-y-auto rounded-lg pr-1">
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {episodes.map((episode) => (
                      <button
                        key={episode.id}
                        onClick={() =>
                          router.push(
                            watchHref(
                              episode.id,
                              // Always AniList numeric id — never SEO slug from route params
                              String(
                                isAniListNumericId(String(selectedSeasonId))
                                  ? selectedSeasonId
                                  : anime.id
                              )
                            )
                          )
                        }
                        className="bg-gray-700/50 hover:bg-gray-700 rounded-lg p-4 transition-colors text-left"
                      >
                        <div className="text-white font-semibold">Episode {episode.number}</div>
                        {episode.title && episode.title !== `Episode ${episode.number}` && (
                          <div className="text-gray-400 text-sm mt-1 line-clamp-2">{episode.title}</div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-center py-12">
                  {isUnreleasedSeason ? (
                    <>
                      <p className="text-amber-400 font-medium mb-2">
                        This season has not been released yet
                      </p>
                      <p className="text-gray-400 text-sm">
                        {releaseYear
                          ? `Episodes will appear here when it starts airing in ${releaseYear}.`
                          : 'Episodes will appear here when it starts airing.'}
                        {(seasons.length > 1 || movies.length > 0) &&
                          ' You can watch another season from the selector above.'}
                      </p>
                    </>
                  ) : (
                    <p className="text-gray-400">
                      {seasons.length > 1 || movies.length > 0
                        ? 'No episodes for this season. Try selecting another season or movie above.'
                        : 'No episode information available for this anime.'}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Sidebar: Synopsis at top, then Studios & Status */}
          <div className="space-y-4 md:space-y-6">
            <AnimeSynopsisAd />
            {/* Synopsis (accordion: 3 lines by default, expand to see full) */}
            <div className="bg-gray-800/50 rounded-lg p-4 md:p-6">
              <button
                type="button"
                onClick={() => setSynopsisExpanded((e) => !e)}
                className="flex items-center gap-2 w-full text-left mb-3 md:mb-4 group"
                aria-expanded={synopsisExpanded}
              >
                <ChevronDown
                  className={`w-5 h-5 text-gray-400 shrink-0 transition-transform duration-200 ${synopsisExpanded ? 'rotate-180' : ''}`}
                  aria-hidden
                />
                <h2 className="text-xl md:text-2xl font-bold text-white group-hover:text-blue-400 transition-colors">Synopsis</h2>
              </button>
              <p
                className={`text-gray-300 leading-relaxed text-sm md:text-base ${synopsisExpanded ? '' : 'line-clamp-3'}`}
              >
                {description}
              </p>
            </div>

            {/* Studios */}
            {anime.studios?.nodes && anime.studios.nodes.length > 0 && (
              <div className="bg-gray-800/50 rounded-lg p-4 md:p-6">
                <h3 className="text-lg font-bold text-white mb-3">Studios</h3>
                {anime.studios.nodes.map((studio, index) => (
                  <div key={index} className="text-gray-300">{studio.name}</div>
                ))}
              </div>
            )}

            {/* Status */}
            {anime.status && (
              <div className="bg-gray-800/50 rounded-lg p-4 md:p-6">
                <h3 className="text-lg font-bold text-white mb-3">Status</h3>
                <p className="text-gray-300 capitalize">{anime.status.toLowerCase().replaceAll('_', ' ')}</p>
              </div>
            )}
          </div>
        </div>

        {/* Recommended for you + Most Popular */}
        <RecommendedAnimeRow
          title="Recommended for you"
          anime={trendingAnime.slice(0, 12)}
          isLoading={isTrendingLoading}
          className="mt-8"
        />
        <RecommendedAnimeRow
          title="Most Popular"
          anime={popularAnimeFiltered.slice(0, 12)}
          isLoading={isPopularLoading}
          className="mt-8"
        />
      </div>
    </div>
  );
}
