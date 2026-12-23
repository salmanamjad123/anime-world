/**
 * Discord webhook helper for daily social posts.
 */

import type { DailySocialPost } from './daily-post';
import type { InstagramPublishResult } from './instagram';

type DiscordEmbed = {
  title: string;
  description: string;
  url?: string;
  color?: number;
  image?: { url: string };
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
};

export async function sendDailySocialPostToDiscord(
  post: DailySocialPost,
  instagram?: InstagramPublishResult | null,
  webhookUrl = process.env.DISCORD_WEBHOOK_URL
): Promise<void> {
  if (!webhookUrl) {
    throw new Error('DISCORD_WEBHOOK_URL is not configured');
  }

  const posted = Boolean(instagram?.mediaId);
  const embed: DiscordEmbed = {
    title: `${posted ? 'Posted' : 'Daily social draft'} · ${post.kindLabel} · ${post.title}`,
    description: [
      posted
        ? 'Published to Instagram. Caption used:'
        : 'Copy the caption below and post on Instagram / TikTok.',
      '',
      '```',
      post.caption,
      '```',
    ].join('\n'),
    url: instagram?.permalink || post.pageUrl,
    color: posted ? 0x22c55e : 0x3b82f6,
    image: post.coverImage ? { url: post.coverImage } : undefined,
    fields: [
      { name: 'Type', value: `${post.kindLabel} · ${post.format}`, inline: true },
      { name: 'Page', value: post.pageUrl, inline: false },
      {
        name: 'Score',
        value: post.score ? `${post.score}/10` : 'N/A',
        inline: true,
      },
      {
        name: 'Genres',
        value: post.genres.slice(0, 4).join(', ') || 'N/A',
        inline: true,
      },
      ...(instagram?.permalink
        ? [{ name: 'Instagram', value: instagram.permalink, inline: false }]
        : []),
    ],
    footer: {
      text: posted
        ? 'Anime Village · posted to Instagram'
        : 'Anime Village · auto draft (Instagram not posted)',
    },
  };

  const content = posted
    ? `✅ **Posted to Instagram** · ${post.kindLabel}`
    : [
        '📱 **Ready to post**',
        `Type: ${post.kindLabel} (${post.format})`,
        '1) Save the cover image',
        '2) Copy the caption in the embed',
        '3) Post on Instagram / TikTok',
      ].join('\n');

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content,
      embeds: [embed],
      allowed_mentions: { parse: [] },
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Discord webhook failed (${res.status}): ${body}`);
  }
}
