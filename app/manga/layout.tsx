/**
 * Manga Layout
 * Shared layout for manga section
 */

import type { Metadata } from 'next';
import { SITE_NAME, SITE_URL } from '@/constants/site';

export const metadata: Metadata = {
  title: {
    default: 'Read Manga Online Free',
    template: `%s | ${SITE_NAME}`,
  },
  description: `Read manga online free on ${SITE_NAME}. Discover trending and popular manga with fast-loading chapters.`,
  alternates: { canonical: `${SITE_URL}/manga` },
};

export default function MangaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
