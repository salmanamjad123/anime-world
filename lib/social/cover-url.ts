/**
 * Public JPEG cover URLs for Instagram. Meta only accepts JPEG image posts.
 */

import { SITE_URL } from '@/constants/site';

const ALLOWED_COVER_HOSTS = new Set([
  's4.anilist.co',
  's5.anilist.co',
  'img.anili.st',
  'cdn.myanimelist.net',
]);

export function isAllowedSocialCoverUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && ALLOWED_COVER_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export function buildInstagramCoverUrl(sourceUrl: string): string {
  const base = SITE_URL.replace(/\/$/, '');
  return `${base}/api/social/cover?src=${encodeURIComponent(sourceUrl)}`;
}
