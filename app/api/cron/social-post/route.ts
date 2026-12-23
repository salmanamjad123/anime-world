/**
 * Cron: Daily varied social post → Instagram, then Discord log
 * Schedule: once per day (see vercel.json)
 *
 * Auth: Authorization: Bearer $CRON_SECRET
 */

import { NextResponse } from 'next/server';
import { createDailySocialPost } from '@/lib/social/daily-post';
import { sendDailySocialPostToDiscord } from '@/lib/social/discord';
import {
  isInstagramConfigured,
  publishDailySocialPostToInstagram,
} from '@/lib/social/instagram';

export const maxDuration = 60;

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return request.headers.get('authorization') === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!process.env.DISCORD_WEBHOOK_URL) {
    return NextResponse.json(
      { error: 'DISCORD_WEBHOOK_URL is not configured' },
      { status: 500 }
    );
  }

  try {
    const post = await createDailySocialPost();
    let instagram = null;
    let instagramError: string | null = null;

    if (isInstagramConfigured()) {
      try {
        instagram = await publishDailySocialPostToInstagram(post);
      } catch (error) {
        instagramError = error instanceof Error ? error.message : String(error);
        console.error('[Cron] Instagram publish failed:', error);
      }
    }

    await sendDailySocialPostToDiscord(post, instagram);

    if (instagramError) {
      return NextResponse.json(
        {
          ok: false,
          animeId: post.animeId,
          title: post.title,
          kind: post.kind,
          pageUrl: post.pageUrl,
          instagramError,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      animeId: post.animeId,
      title: post.title,
      kind: post.kind,
      format: post.format,
      pageUrl: post.pageUrl,
      instagram: instagram
        ? { mediaId: instagram.mediaId, permalink: instagram.permalink }
        : null,
    });
  } catch (error) {
    console.error('[Cron] social-post failed:', error);
    return NextResponse.json(
      { ok: false, error: String(error) },
      { status: 500 }
    );
  }
}
