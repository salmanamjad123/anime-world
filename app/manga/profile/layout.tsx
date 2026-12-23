import type { Metadata } from 'next';
import { SITE_NAME } from '@/constants/site';

export const metadata: Metadata = {
  title: 'Manga Profile',
  description: `Manage your ${SITE_NAME} manga list and continue reading.`,
  robots: { index: false, follow: false },
  alternates: { canonical: '/manga/profile' },
};

export default function MangaProfileLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
