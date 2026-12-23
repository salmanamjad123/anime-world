import type { Metadata } from 'next';
import { SITE_NAME } from '@/constants/site';

export const metadata: Metadata = {
  title: 'My Profile',
  description: `Manage your ${SITE_NAME} profile, watchlist, and continue watching.`,
  robots: { index: false, follow: false },
  alternates: { canonical: '/profile' },
};

export default function ProfileLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
