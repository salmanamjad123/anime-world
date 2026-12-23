/**
 * Anime Detail Layout - Dynamic SEO metadata per anime.
 * Resolve the real title for crawlers; do not invent titles from stripped slugs.
 */

import { Suspense } from 'react';
import type { Metadata } from 'next';
import { cache } from 'react';
import { getAnimeById } from '@/lib/api/anilist';
import { getHiAnimeInfo } from '@/lib/api/hianime';
import { getPreferredTitle, stripHtml } from '@/lib/utils';
import { resolveAnimeImageUrl } from '@/lib/utils/image-url';
import { SITE_URL, SITE_NAME } from '@/constants/site';
import {
  buildAnimeDetailUrl,
  isAniListNumericId,
  resolveAnimeSlug,
  resolveAnilistIdFromSegment,
  resolveAnimeRouteTarget,
  titleFromAnimeSegment,
} from '@/lib/seo/anime-slug';
import type { Anime } from '@/types';

const getAnimeForMetadata = cache(async (id: string): Promise<Anime | null> => {
  try {
    const anilistId = isAniListNumericId(id)
      ? id
      : await resolveAnilistIdFromSegment(id, { allowLookup: true });
    if (anilistId) {
      const result = await getAnimeById(anilistId);
      if (result?.data?.Media) return result.data.Media;
    }

    const target = await resolveAnimeRouteTarget(id);
    if (target.type === 'hianime') {
      const info = await getHiAnimeInfo(target.slug);
      if (!info) return null;
      const poster = resolveAnimeImageUrl(info.poster);
      return {
        id: info.id,
        title: { romaji: info.name, english: info.name, native: info.name ?? '' },
        description: info.description ?? undefined,
        coverImage: {
          large: poster,
          medium: poster,
          extraLarge: poster,
        },
        bannerImage: poster,
        genres: Array.isArray(info.genres) ? info.genres : [],
        averageScore: undefined,
        status: undefined,
        seasonYear: undefined,
        episodes: undefined,
        duration: undefined,
        format: undefined,
        studios: undefined,
      };
    }

    return null;
  } catch {
    return null;
  }
});

const resolveSlugForPage = cache(
  async (id: string, anime: Anime | null): Promise<string | null> => {
    if (!anime) return id;

    const anilistId = isAniListNumericId(id)
      ? id
      : (await resolveAnilistIdFromSegment(id, { allowLookup: true })) ??
        (isAniListNumericId(String(anime.id)) ? String(anime.id) : null);

    if (!anilistId) {
      return anime.slug ?? id;
    }

    return (
      (await resolveAnimeSlug(anilistId, getPreferredTitle(anime.title), anime.episodes, {
        allowLookup: true,
      })) ?? id
    );
  }
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const anime = await getAnimeForMetadata(id);

  if (!anime && isAniListNumericId(id)) {
    return {
      title: 'Anime Not Found',
      description: `This anime could not be found on ${SITE_NAME}.`,
      robots: { index: false, follow: false },
    };
  }

  const title = anime ? getPreferredTitle(anime.title) : titleFromAnimeSegment(id);
  const synopsis = anime?.description
    ? stripHtml(anime.description).replace(/\s+/g, ' ').trim()
    : '';
  const year = anime?.seasonYear ? ` (${anime.seasonYear})` : '';
  const seoTail = `Watch ${title} online free with English sub and dub on ${SITE_NAME}.`;
  const description = synopsis
    ? `${synopsis.slice(0, 110).trim()}${synopsis.length > 110 ? '…' : ''} ${seoTail}`.slice(
        0,
        160
      )
    : `${seoTail}${year ? ` Released${year}.` : ''}`.slice(0, 160);
  const pageTitle = `Watch ${title}${year} Online Free (Sub & Dub)`;
  const slug = anime ? await resolveSlugForPage(id, anime) : id;
  const canonicalUrl = buildAnimeDetailUrl(
    anime && isAniListNumericId(String(anime.id)) ? String(anime.id) : id,
    slug
  );
  const image =
    anime?.bannerImage ||
    anime?.coverImage?.extraLarge ||
    anime?.coverImage?.large ||
    `${SITE_URL}/opengraph-image`;

  const titleVariants = anime
    ? [anime.title.english, anime.title.romaji, anime.title.native].filter(
        (t): t is string => Boolean(t?.trim())
      )
    : [title];

  return {
    title: pageTitle,
    description,
    keywords: [title, ...titleVariants.filter((t) => t !== title), `watch ${title} online free`],
    openGraph: {
      title: `${pageTitle} | ${SITE_NAME}`,
      description,
      url: canonicalUrl,
      siteName: SITE_NAME,
      type: 'website',
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: `${title} poster on ${SITE_NAME}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${pageTitle} | ${SITE_NAME}`,
      description,
    },
    alternates: {
      canonical: canonicalUrl,
    },
    robots: {
      index: Boolean(anime) || !isAniListNumericId(id),
      follow: true,
    },
  };
}

function buildAnimeJsonLd(anime: Anime, canonicalUrl: string) {
  const title = getPreferredTitle(anime.title);
  const description = anime.description
    ? stripHtml(anime.description).slice(0, 300)
    : `Watch ${title} online free with English sub and dub on ${SITE_NAME}.`;
  const image =
    anime.bannerImage ||
    anime.coverImage?.extraLarge ||
    anime.coverImage?.large;

  const tvSeries = {
    '@context': 'https://schema.org',
    '@type': 'TVSeries',
    name: title,
    alternateName: [anime.title.english, anime.title.romaji, anime.title.native].filter(
      (t): t is string => Boolean(t?.trim()) && t !== title
    ),
    description,
    image: image ? [image] : undefined,
    url: canonicalUrl,
    genre: anime.genres || [],
    ...(anime.averageScore && anime.popularity
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: (anime.averageScore / 10).toFixed(1),
            bestRating: '10',
            ratingCount: anime.popularity,
          },
        }
      : {}),
    numberOfEpisodes: anime.episodes,
  };

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: 'Anime', item: `${SITE_URL}/search` },
      { '@type': 'ListItem', position: 3, name: title, item: canonicalUrl },
    ],
  };

  return [tvSeries, breadcrumb];
}

async function AnimeJsonLd({ id }: { id: string }) {
  const anime = await getAnimeForMetadata(id);
  if (!anime) return null;
  const slug = await resolveSlugForPage(id, anime);
  const canonicalUrl = buildAnimeDetailUrl(
    isAniListNumericId(String(anime.id)) ? String(anime.id) : id,
    slug
  );

  return (
    <>
      {buildAnimeJsonLd(anime, canonicalUrl).map((schema, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
        />
      ))}
    </>
  );
}

async function AnimeCrawlSummary({ id }: { id: string }) {
  const anime = await getAnimeForMetadata(id);
  if (!anime) return null;

  const title = getPreferredTitle(anime.title);
  const synopsis = anime.description
    ? stripHtml(anime.description).replace(/\s+/g, ' ').trim()
    : '';
  const genres = (anime.genres || []).slice(0, 6).join(', ');
  const episodeText = anime.episodes ? `${anime.episodes} episodes` : 'episodes';

  return (
    <section className="border-t border-gray-800 bg-gray-950/40">
      <div className="container mx-auto max-w-6xl px-4 py-8">
        <h2 className="text-lg font-semibold text-white">
          Watch {title} online free
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-gray-400">
          Stream {title} with English sub and dub on {SITE_NAME}. {episodeText}
          {anime.seasonYear ? ` · ${anime.seasonYear}` : ''}
          {genres ? ` · ${genres}` : ''}.
        </p>
        {synopsis ? (
          <p className="mt-3 text-sm leading-relaxed text-gray-500">{synopsis}</p>
        ) : null}
      </div>
    </section>
  );
}

export default async function AnimeDetailLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <>
      <Suspense fallback={null}>
        <AnimeJsonLd id={id} />
      </Suspense>
      {children}
      <Suspense fallback={null}>
        <AnimeCrawlSummary id={id} />
      </Suspense>
    </>
  );
}
