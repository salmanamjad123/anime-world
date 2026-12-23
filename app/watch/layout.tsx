import type { Metadata } from 'next';

/**
 * Watch HTML is an anonymous client shell. ISR so Cloudflare can HIT /watch.
 * Episode URLs stay crawl-blocked; keep them out of the index if discovered.
 */
export const revalidate = 60;

export const metadata: Metadata = {
  title: 'Watch Episode',
  robots: { index: false, follow: true },
};

export default function WatchLayout({ children }: { children: React.ReactNode }) {
  return children;
}
