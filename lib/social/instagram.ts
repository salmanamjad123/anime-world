/**
 * Publish daily social posts to Instagram via the Graph API.
 * Unified Login tokens use graph.facebook.com.
 */

import { instagramImageUrls, type DailySocialPost } from './daily-post';

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';

export type InstagramPublishResult = {
  mediaId: string;
  permalink: string | null;
};

type GraphError = {
  error?: { message?: string };
  id?: string;
  status_code?: string;
  permalink?: string;
};

function instagramConfig() {
  const userId = process.env.INSTAGRAM_USER_ID?.trim();
  const accessToken = process.env.INSTAGRAM_ACCESS_TOKEN?.trim();
  if (!userId || !accessToken) return null;
  return { userId, accessToken };
}

export function isInstagramConfigured(): boolean {
  return Boolean(instagramConfig());
}

async function graphPost(
  path: string,
  params: Record<string, string>,
  accessToken: string
): Promise<GraphError> {
  const body = new URLSearchParams({ ...params, access_token: accessToken });
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const json = (await res.json().catch(() => ({}))) as GraphError;
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || `Instagram request failed (${res.status})`);
  }
  return json;
}

async function graphGet(path: string, accessToken: string, fields: string): Promise<GraphError> {
  const url = new URL(`${GRAPH_BASE}${path}`);
  url.searchParams.set('fields', fields);
  url.searchParams.set('access_token', accessToken);
  const res = await fetch(url);
  const json = (await res.json().catch(() => ({}))) as GraphError;
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || `Instagram lookup failed (${res.status})`);
  }
  return json;
}

async function waitForContainer(containerId: string, accessToken: string): Promise<void> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const status = await graphGet(`/${containerId}`, accessToken, 'status_code');
    if (status.status_code === 'FINISHED' || status.status_code === 'PUBLISHED') return;
    if (status.status_code === 'ERROR' || status.status_code === 'EXPIRED') {
      throw new Error(`Instagram container ${status.status_code.toLowerCase()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}

async function createImageContainer(
  userId: string,
  accessToken: string,
  imageUrl: string,
  caption?: string,
  carouselItem = false
): Promise<string> {
  const created = await graphPost(
    `/${userId}/media`,
    {
      image_url: imageUrl,
      ...(caption ? { caption } : {}),
      ...(carouselItem ? { is_carousel_item: 'true' } : {}),
    },
    accessToken
  );
  if (!created.id) throw new Error('Instagram did not return a media container');
  await waitForContainer(created.id, accessToken);
  return created.id;
}

export async function publishDailySocialPostToInstagram(
  post: DailySocialPost
): Promise<InstagramPublishResult> {
  const config = instagramConfig();
  if (!config) {
    throw new Error('INSTAGRAM_USER_ID or INSTAGRAM_ACCESS_TOKEN is not configured');
  }

  const imageUrls = instagramImageUrls(post);
  if (!imageUrls.length) {
    throw new Error('Daily social post has no cover image');
  }

  let creationId: string;
  if (post.format === 'carousel' && imageUrls.length >= 2) {
    const children: string[] = [];
    for (const imageUrl of imageUrls.slice(0, 10)) {
      children.push(
        await createImageContainer(config.userId, config.accessToken, imageUrl, undefined, true)
      );
    }
    const carousel = await graphPost(
      `/${config.userId}/media`,
      {
        media_type: 'CAROUSEL',
        children: children.join(','),
        caption: post.caption,
      },
      config.accessToken
    );
    if (!carousel.id) throw new Error('Instagram did not return a carousel container');
    await waitForContainer(carousel.id, config.accessToken);
    creationId = carousel.id;
  } else {
    creationId = await createImageContainer(
      config.userId,
      config.accessToken,
      imageUrls[0],
      post.caption
    );
  }

  const published = await graphPost(
    `/${config.userId}/media_publish`,
    { creation_id: creationId },
    config.accessToken
  );
  if (!published.id) throw new Error('Instagram did not return a published media id');

  let permalink: string | null = null;
  try {
    const media = await graphGet(`/${published.id}`, config.accessToken, 'permalink');
    permalink = media.permalink ?? null;
  } catch {
    permalink = null;
  }

  return { mediaId: published.id, permalink };
}
