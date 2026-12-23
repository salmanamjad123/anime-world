/**
 * GET /api/social/cover?src=<anilist cover>
 * Serves a public JPEG so Instagram can fetch the daily post image.
 */

import { NextRequest, NextResponse } from 'next/server';
import { isAllowedSocialCoverUrl } from '@/lib/social/cover-url';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const src = request.nextUrl.searchParams.get('src')?.trim() ?? '';
  if (!src || !isAllowedSocialCoverUrl(src)) {
    return NextResponse.json({ error: 'Invalid cover URL' }, { status: 400 });
  }

  try {
    const { default: sharp } = await import('sharp');
    const upstream = await fetch(src, {
      headers: { Accept: 'image/*' },
      cache: 'force-cache',
    });
    if (!upstream.ok) {
      return NextResponse.json({ error: 'Cover fetch failed' }, { status: 502 });
    }

    const input = Buffer.from(await upstream.arrayBuffer());
    const jpeg = await sharp(input)
      .rotate()
      .resize(1080, 1350, { fit: 'cover', position: 'centre' })
      .jpeg({ quality: 86, mozjpeg: true })
      .toBuffer();

    return new NextResponse(jpeg, {
      status: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
        'CDN-Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
      },
    });
  } catch (error) {
    console.error('[social/cover] failed:', error);
    return NextResponse.json({ error: 'Cover conversion failed' }, { status: 500 });
  }
}
