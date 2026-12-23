import { cache } from 'react';
import { getMangaById } from '@/lib/api/anilist-manga';
import { getPreferredTitle, stripHtml } from '@/lib/utils';
import { SITE_URL, SITE_NAME } from '@/constants/site';
import type { Manga } from '@/types';

const getMangaForMetadata = cache(async (id: string): Promise<Manga | null> => {
  try {
    const result = await getMangaById(id);
    return result?.data?.Media ?? null;
  } catch {
    return null;
  }
});

function buildMangaJsonLd(manga: Manga, canonicalUrl: string) {
  const title = getPreferredTitle(manga.title);
  const description = manga.description
    ? stripHtml(manga.description).slice(0, 300)
    : `Read ${title} manga online free on ${SITE_NAME}.`;
  const image =
    manga.bannerImage ||
    manga.coverImage?.extraLarge ||
    manga.coverImage?.large;

  return {
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: title,
    description,
    image: image ? [image] : undefined,
    url: canonicalUrl,
    genre: manga.genres || [],
  };
}

async function MangaJsonLd({ id }: { id: string }) {
  const manga = await getMangaForMetadata(id);
  if (!manga) return null;
  const canonicalUrl = `${SITE_URL}/manga/${id}`;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(buildMangaJsonLd(manga, canonicalUrl)),
      }}
    />
  );
}

async function MangaCrawlSummary({ id }: { id: string }) {
  const manga = await getMangaForMetadata(id);
  if (!manga) return null;

  const title = getPreferredTitle(manga.title);
  const synopsis = manga.description
    ? stripHtml(manga.description).replace(/\s+/g, ' ').trim()
    : '';
  const genres = (manga.genres || []).slice(0, 6).join(', ');
  const chapterText = manga.chapters ? `${manga.chapters} chapters` : 'chapters';

  return (
    <section className="border-t border-gray-800 bg-gray-950/40">
      <div className="container mx-auto max-w-6xl px-4 py-8">
        <h2 className="text-lg font-semibold text-white">
          Read {title} manga online free
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-gray-400">
          Read {title} on {SITE_NAME}. {chapterText}
          {genres ? ` · ${genres}` : ''}.
        </p>
        {synopsis ? (
          <p className="mt-3 text-sm leading-relaxed text-gray-500">{synopsis}</p>
        ) : null}
      </div>
    </section>
  );
}

export default async function MangaDetailContentLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <>
      <MangaJsonLd id={id} />
      {children}
      <MangaCrawlSummary id={id} />
    </>
  );
}
