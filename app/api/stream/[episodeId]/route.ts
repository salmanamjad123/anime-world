/**
 * Stream API Route
 * GET /api/stream/[episodeId] - Get streaming sources for an episode
 *
 * 3-tier cache: Redis → Firestore → HiAnime
 * ?refresh=true - bypass cache for broken link recovery
 */

import { NextRequest } from 'next/server';
import { getHiAnimeStreamSources } from '@/lib/api/hianime';
import { getStreamCached } from '@/lib/api/stream-cache';
import { cachedJson, uncachedJson } from '@/lib/http-cache';
import { rejectIfRateLimited, streamRateLimiter } from '@/lib/utils/rate-limiter';

export const maxDuration = 20;

/** HLS URLs expire in ~5–8 min. 60s CDN cache collapses duplicate plays. */
const STREAM_CDN_TTL_S = 60;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ episodeId: string }> }
) {
  const limited = rejectIfRateLimited(request, streamRateLimiter, 'stream');
  if (limited) return limited;

  try {
    const { episodeId: rawEpisodeId } = await params;
    let episodeId = decodeURIComponent(rawEpisodeId);

    // Get query parameters
    const url = new URL(request.url);
    
    // IMPORTANT: Next.js treats ?ep=123 as a query param, not part of the route
    // So we need to reconstruct the full episode ID from both path and query
    const epParam = url.searchParams.get('ep');
    if (epParam && !episodeId.includes('?ep=')) {
      episodeId = `${episodeId}?ep=${epParam}`;
    }

    if (!episodeId) {
      return uncachedJson({ error: 'Episode ID is required' }, 400);
    }

    // Get language preference and server
    const category = (url.searchParams.get('category') || 'sub') as 'sub' | 'dub' | 'raw';
    const server = url.searchParams.get('server') || 'hd-1';
    const forceRefresh = url.searchParams.get('refresh') === 'true';

    // Validate episode ID format (HiAnime format required)
    if (!episodeId.includes('?ep=')) {
      console.error('❌ [Stream API] Invalid episode ID format (missing ?ep=)');
      return uncachedJson(
        {
          error: 'Streaming server down',
          message: 'The streaming server was unavailable when this page loaded. Please go back to the anime page and refresh, then try again.',
          episodeId,
        },
        503
      );
    }

    // Fetch streaming sources: Redis → Firestore → HiAnime (no blocking health pre-check)
    const serversToTry = server === 'hd-1' ? ['hd-1', 'hd-2'] : [server];
    let lastError: unknown;

    const httpStatus = (error: unknown) => {
      const err = error as { response?: { status?: number }; status?: number };
      return err?.response?.status ?? err?.status ?? 0;
    };

    try {
      for (const tryServer of serversToTry) {
        try {
          const sources = await getStreamCached(
            episodeId,
            tryServer,
            category,
            () => getHiAnimeStreamSources(episodeId, category, tryServer),
            forceRefresh
          );

          // Accept HLS sources OR embed-only (Anikoto/Megaplay iframe playback)
          if (
            (sources?.sources && sources.sources.length > 0) ||
            sources?.embedUrl
          ) {
            if (forceRefresh) return uncachedJson(sources, 200);
            return cachedJson(sources, STREAM_CDN_TTL_S, { swr: 180 });
          }
        } catch (err) {
          lastError = err;
          const status = httpStatus(err);
          // 5xx or a dead connection means the catalog is down — don't hit it again.
          if (status === 0 || status >= 500) break;
        }
      }

      throw lastError ?? new Error('No streaming sources available');
    } catch (error: any) {
      console.warn(
        `[Stream API] failed episode=${episodeId} status=${httpStatus(error)} ${error?.message ?? ''}`
      );
    }
    
    return uncachedJson(
      {
        error: 'Streaming server down',
        message: 'The streaming server is temporarily unavailable. Please try again later.',
        episodeId,
        suggestions: [
          'Refresh the page and try again',
          'Try a different server (hd-1, hd-2)',
        ],
      },
      503
    );
  } catch (error: any) {
    console.warn(`[Stream API] ${error?.message ?? 'unknown error'}`);
    
    return uncachedJson(
      {
        error: 'Failed to fetch streaming sources',
        message: error.message,
        stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
      },
      500
    );
  }
}
