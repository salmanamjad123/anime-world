import type { Metadata } from 'next';
import { SITE_URL } from '@/constants/site';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return {
    title: {
      absolute: 'Read Manga Chapter | Anime Village',
    },
    robots: { index: false, follow: true },
    alternates: { canonical: `${SITE_URL}/manga/${id}` },
  };
}

export default function MangaReadLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
