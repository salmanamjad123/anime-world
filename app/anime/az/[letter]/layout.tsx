import type { Metadata } from 'next';
import { SITE_NAME, SITE_URL } from '@/constants/site';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ letter: string }>;
}): Promise<Metadata> {
  const { letter: raw } = await params;
  const letter = decodeURIComponent(raw || 'a');
  const display =
    letter === '0-9' ? '0-9' : letter === 'other' ? 'Other' : letter.toUpperCase();
  const pageTitle = `Browse Anime Starting With ${display}`;
  const description = `Browse anime titles starting with ${display} on ${SITE_NAME}. Watch online free with English sub and dub.`;
  const url = `${SITE_URL}/anime/az/${encodeURIComponent(letter)}`;

  return {
    title: pageTitle,
    description,
    alternates: { canonical: url },
    openGraph: {
      title: `${pageTitle} | ${SITE_NAME}`,
      description,
      url,
    },
  };
}

export default function AnimeAzLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
