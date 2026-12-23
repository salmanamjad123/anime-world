/**
 * Build a daily Instagram / TikTok post with rotating content types.
 */

import {
  getAnimeBySeason,
  getPopularAnime,
  getTopRatedAnime,
  getTrendingAnime,
  searchAnime,
} from '@/lib/api/anilist';
import { getPreferredTitle, stripHtml } from '@/lib/utils';
import { ROUTES } from '@/constants/routes';
import { SITE_NAME, SITE_URL } from '@/constants/site';
import { buildInstagramCoverUrl } from '@/lib/social/cover-url';
import type { Anime, AnimeSeason } from '@/types';

export type SocialPostKind =
  | 'trending'
  | 'seasonal'
  | 'top-rated'
  | 'genre'
  | 'hidden-gem'
  | 'movie'
  | 'top-three';

export type DailySocialPost = {
  kind: SocialPostKind;
  kindLabel: string;
  format: 'image' | 'carousel';
  animeId: string;
  title: string;
  score: string | null;
  genres: string[];
  synopsis: string;
  coverImage: string | null;
  coverImages: string[];
  pageUrl: string;
  caption: string;
  hashtags: string;
};

const POST_KINDS: SocialPostKind[] = [
  'trending',
  'seasonal',
  'genre',
  'top-rated',
  'hidden-gem',
  'movie',
  'top-three',
];

const KIND_LABELS: Record<SocialPostKind, string> = {
  trending: 'Trending now',
  seasonal: 'This season',
  'top-rated': 'Top rated',
  genre: 'Genre spotlight',
  'hidden-gem': 'Hidden gem',
  movie: 'Movie night',
  'top-three': 'Top 3 picks',
};

const GENRE_ROTATION = [
  'Action',
  'Romance',
  'Comedy',
  'Fantasy',
  'Horror',
  'Sports',
  'Slice of Life',
  'Mystery',
  'Adventure',
  'Drama',
];

function dayOfYear(date = new Date()): number {
  const start = new Date(date.getFullYear(), 0, 0);
  return Math.floor((date.getTime() - start.getTime()) / 86_400_000);
}

function currentSeason(date: Date): { season: AnimeSeason; year: number } {
  const month = date.getMonth() + 1;
  const year = date.getFullYear();
  if (month === 12) return { season: 'WINTER', year: year + 1 };
  if (month <= 2) return { season: 'WINTER', year };
  if (month <= 5) return { season: 'SPRING', year };
  if (month <= 8) return { season: 'SUMMER', year };
  return { season: 'FALL', year };
}

function pickKind(date: Date): SocialPostKind {
  return POST_KINDS[dayOfYear(date) % POST_KINDS.length];
}

function pickItem<T>(items: T[], date: Date, salt = 0): T {
  return items[(dayOfYear(date) + salt) % items.length];
}

function coverOf(anime: Anime): string | null {
  return anime.coverImage?.extraLarge || anime.coverImage?.large || null;
}

function pageUrlFor(anime: Anime): string {
  return `${SITE_URL.replace(/\/$/, '')}${ROUTES.ANIME_DETAIL(anime)}`;
}

function scoreOf(anime: Anime): string | null {
  return anime.averageScore ? (anime.averageScore / 10).toFixed(1) : null;
}

function blurbOf(anime: Anime, max = 140): string {
  const text = anime.description
    ? stripHtml(anime.description).replace(/\s+/g, ' ').trim()
    : 'Stream it free in sub and dub.';
  if (text.length <= max) return text.endsWith('.') ? text : `${text}.`;
  return `${text.slice(0, max).trim()}…`;
}

function buildHashtags(title: string, genres: string[], kind: SocialPostKind): string {
  const slug = title
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4)
    .join('');

  const genreTags = genres
    .slice(0, 3)
    .map((g) => `#${g.replace(/[^a-zA-Z0-9]/g, '')}`)
    .filter((t) => t.length > 1);

  const kindTags: Record<SocialPostKind, string[]> = {
    trending: ['#TrendingAnime', '#AnimeTok'],
    seasonal: ['#SeasonalAnime', '#NewAnime'],
    'top-rated': ['#TopRatedAnime', '#MustWatchAnime'],
    genre: ['#AnimeRecommendation', '#AnimeList'],
    'hidden-gem': ['#HiddenGem', '#UnderratedAnime'],
    movie: ['#AnimeMovie', '#MovieNight'],
    'top-three': ['#AnimeRecommendations', '#Watchlist'],
  };

  return [
    `#${slug || 'Anime'}`,
    '#Anime',
    '#AnimeVillage',
    '#WatchAnime',
    ...kindTags[kind],
    ...genreTags,
  ].join(' ');
}

function captionLines(lines: Array<string | null>): string {
  return lines.filter((line) => line !== null).join('\n');
}

function buildSingleCaption(
  kind: Exclude<SocialPostKind, 'top-three'>,
  anime: Anime,
  pageUrl: string,
  date: Date,
  extra?: string
): string {
  const title = getPreferredTitle(anime.title);
  const score = scoreOf(anime);
  const genres = (anime.genres || []).slice(0, 3).join(' · ');
  const variant = dayOfYear(date) % 3;
  const scoreLine = score ? `⭐ ${score}/10${genres ? ` · ${genres}` : ''}` : genres || null;
  const hashtags = buildHashtags(title, anime.genres || [], kind);

  const hooks: Record<Exclude<SocialPostKind, 'top-three'>, string[]> = {
    trending: [
      `🔥 Trending now: ${title}`,
      `Everyone is watching ${title} right now.`,
      `📈 ${title} is climbing the charts today.`,
    ],
    seasonal: [
      `🌸 This season: ${title}`,
      `New season pick: ${title}`,
      `Airing now and worth starting: ${title}`,
    ],
    'top-rated': [
      `🏆 Top rated: ${title}`,
      `If you only watch one classic this week, make it ${title}.`,
      `High score, easy recommendation: ${title}`,
    ],
    genre: [
      `🎯 ${extra || 'Genre'} spotlight: ${title}`,
      `Need a ${extra || 'new'} anime? Start with ${title}.`,
      `${extra || 'Genre'} fans, this one is for you: ${title}`,
    ],
    'hidden-gem': [
      `💎 Hidden gem: ${title}`,
      `Underrated and easy to binge: ${title}`,
      `Not everyone is talking about ${title} yet.`,
    ],
    movie: [
      `🎬 Movie night: ${title}`,
      `One sitting, full story: ${title}`,
      `Weekend movie pick: ${title}`,
    ],
  };

  const hook = hooks[kind][variant];
  const cta =
    variant === 0
      ? `▶ Watch free on ${SITE_NAME}`
      : variant === 1
        ? `Watch it free in sub and dub on ${SITE_NAME}`
        : `Save this for later, then stream it on ${SITE_NAME}`;

  return captionLines([
    hook,
    scoreLine,
    '',
    blurbOf(anime),
    '',
    cta,
    pageUrl,
    '',
    hashtags,
  ]);
}

function buildTopThreeCaption(items: Anime[], date: Date): string {
  const variant = dayOfYear(date) % 2;
  const header =
    variant === 0
      ? '🔥 Top 3 to watch this week'
      : 'Save this list: 3 anime worth starting now';

  const lines = items.map((anime, index) => {
    const title = getPreferredTitle(anime.title);
    const score = scoreOf(anime);
    return `${index + 1}. ${title}${score ? ` · ${score}/10` : ''}`;
  });

  return captionLines([
    header,
    '',
    ...lines,
    '',
    `All three are free in sub and dub on ${SITE_NAME}.`,
    `${SITE_URL.replace(/\/$/, '')}/search`,
    '',
    buildHashtags('Anime Picks', items[0]?.genres || [], 'top-three'),
  ]);
}

async function loadMedia(
  loader: () => Promise<{ data?: { Page?: { media?: Anime[] } } }>
): Promise<Anime[]> {
  const result = await loader();
  return (result?.data?.Page?.media || []).filter((anime) => Boolean(coverOf(anime)));
}

async function loadForKind(
  kind: SocialPostKind,
  date: Date
): Promise<{ items: Anime[]; genre?: string }> {
  switch (kind) {
    case 'trending':
      return { items: await loadMedia(() => getTrendingAnime(1, 12)) };
    case 'seasonal': {
      const { season, year } = currentSeason(date);
      const seasonal = await loadMedia(() => getAnimeBySeason(season, year, 1, 12));
      return { items: seasonal.length ? seasonal : await loadMedia(() => getTrendingAnime(1, 12)) };
    }
    case 'top-rated':
      return { items: await loadMedia(() => getTopRatedAnime(1, 12)) };
    case 'genre': {
      const genre = GENRE_ROTATION[Math.floor(dayOfYear(date) / POST_KINDS.length) % GENRE_ROTATION.length];
      const items = await loadMedia(() =>
        searchAnime({ genres: [genre], sort: 'POPULARITY_DESC' }, 1, 12)
      );
      return {
        items: items.length ? items : await loadMedia(() => getPopularAnime(1, 12)),
        genre,
      };
    }
    case 'hidden-gem': {
      const popular = await loadMedia(() => getPopularAnime(2, 16));
      const gems = popular.filter((anime) => (anime.averageScore || 0) >= 70);
      return { items: gems.length ? gems : popular };
    }
    case 'movie': {
      const movies = await loadMedia(() =>
        searchAnime({ format: 'MOVIE', sort: 'SCORE_DESC' }, 1, 12)
      );
      return { items: movies.length ? movies : await loadMedia(() => getTopRatedAnime(1, 12)) };
    }
    case 'top-three':
      return { items: await loadMedia(() => getTrendingAnime(1, 12)) };
  }
}

function toPost(
  kind: SocialPostKind,
  items: Anime[],
  date: Date,
  genre?: string
): DailySocialPost {
  if (kind === 'top-three') {
    const picks = [0, 1, 2].map((offset) => pickItem(items, date, offset * 3));
    const unique = picks.filter(
      (anime, index, list) => list.findIndex((item) => item.id === anime.id) === index
    );
    const chosen = unique.length >= 2 ? unique.slice(0, 3) : items.slice(0, 3);
    const lead = chosen[0];
    const covers = chosen.map(coverOf).filter((url): url is string => Boolean(url));

    return {
      kind,
      kindLabel: KIND_LABELS[kind],
      format: covers.length >= 2 ? 'carousel' : 'image',
      animeId: String(lead.id),
      title: chosen.map((anime) => getPreferredTitle(anime.title)).join(' · '),
      score: scoreOf(lead),
      genres: lead.genres || [],
      synopsis: chosen.map((anime) => getPreferredTitle(anime.title)).join(', '),
      coverImage: covers[0] || null,
      coverImages: covers,
      pageUrl: `${SITE_URL.replace(/\/$/, '')}/search`,
      caption: buildTopThreeCaption(chosen, date),
      hashtags: buildHashtags('Anime Picks', lead.genres || [], kind),
    };
  }

  const anime = pickItem(items, date, kind.length);
  const title = getPreferredTitle(anime.title);
  const pageUrl = pageUrlFor(anime);
  const cover = coverOf(anime);

  return {
    kind,
    kindLabel: KIND_LABELS[kind],
    format: 'image',
    animeId: String(anime.id),
    title,
    score: scoreOf(anime),
    genres: anime.genres || [],
    synopsis: anime.description ? stripHtml(anime.description).slice(0, 280) : '',
    coverImage: cover,
    coverImages: cover ? [cover] : [],
    pageUrl,
    caption: buildSingleCaption(kind, anime, pageUrl, date, genre),
    hashtags: buildHashtags(title, anime.genres || [], kind),
  };
}

export function instagramImageUrls(post: DailySocialPost): string[] {
  return post.coverImages.map(buildInstagramCoverUrl);
}

export async function createDailySocialPost(
  date = new Date()
): Promise<DailySocialPost> {
  const kind = pickKind(date);
  const loaded = await loadForKind(kind, date);

  if (!loaded.items.length) {
    const fallback = await loadMedia(() => getTrendingAnime(1, 12));
    if (!fallback.length) {
      throw new Error('No anime available for social post');
    }
    return toPost('trending', fallback, date);
  }

  return toPost(kind, loaded.items, date, loaded.genre);
}
