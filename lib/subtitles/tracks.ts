/**
 * Subtitle track helpers.
 * Providers often ship several English files (full, forced, dubtitle).
 * Collapsing them to one "en" track picks the wrong captions for sub vs dub.
 */

import type { Subtitle } from '@/types/stream';

export type AudioCategory = 'sub' | 'dub' | 'raw';

function trackText(sub: Pick<Subtitle, 'lang' | 'label'>): string {
  return `${sub.label || ''} ${sub.lang || ''}`.toLowerCase();
}

export function isEnglishSubtitle(sub: Pick<Subtitle, 'lang' | 'label'>): boolean {
  const text = trackText(sub);
  return (
    sub.lang === 'en' ||
    sub.lang?.startsWith('en-') ||
    text.includes('english') ||
    text.includes(' eng')
  );
}

export function isForcedSubtitle(sub: Pick<Subtitle, 'lang' | 'label'>): boolean {
  return trackText(sub).includes('forced') || sub.lang === 'en-forced';
}

export function isDubtitleSubtitle(sub: Pick<Subtitle, 'lang' | 'label'>): boolean {
  const text = trackText(sub);
  return (
    text.includes('dubtitle') ||
    text.includes('dub title') ||
    sub.lang === 'en-dubtitle'
  );
}

export function normalizeSubtitleLang(label?: string, lang?: string): string {
  const text = `${label || ''} ${lang || ''}`.toLowerCase();

  if (text.includes('english') || lang?.toLowerCase() === 'en') {
    if (text.includes('forced')) return 'en-forced';
    if (text.includes('dubtitle') || text.includes('dub title')) return 'en-dubtitle';
    if (text.includes('sdh') || /\bcc\b/.test(text)) return 'en-sdh';
    if (/\bai\b/.test(text)) return 'en-ai';
    return 'en';
  }
  if (text.includes('japanese') || lang?.toLowerCase() === 'ja') {
    return text.includes('sdh') ? 'ja-sdh' : 'ja';
  }
  if (text.includes('spanish') || lang?.toLowerCase() === 'es') {
    if (text.includes('spain')) return 'es-es';
    if (text.includes('latin')) return 'es-419';
    return 'es';
  }
  if (text.includes('french') || lang?.toLowerCase() === 'fr') return 'fr';
  if (text.includes('portuguese')) {
    if (text.includes('brazil')) return 'pt-br';
    if (text.includes('portugal')) return 'pt-pt';
    return 'pt';
  }
  if (text.includes('chinese')) {
    if (text.includes('traditional')) return 'zh-hant';
    if (text.includes('simplified')) return 'zh-hans';
    return 'zh';
  }

  return (label || lang || 'und').toLowerCase();
}

export function dedupeSubtitlesByUrl(subtitles: Subtitle[]): Subtitle[] {
  const seen = new Set<string>();
  const unique: Subtitle[] = [];
  for (const sub of subtitles) {
    if (!sub.url || seen.has(sub.url)) continue;
    seen.add(sub.url);
    unique.push(sub);
  }
  return unique;
}

/** Forced English only covers on-screen signs, so it is omitted from playback. */
export function withoutForcedSubtitles(subtitles: Subtitle[]): Subtitle[] {
  return subtitles.filter((sub) => !(isEnglishSubtitle(sub) && isForcedSubtitle(sub)));
}

function englishRank(sub: Subtitle, category: AudioCategory): number {
  const forced = isForcedSubtitle(sub);
  const dubtitle = isDubtitleSubtitle(sub);
  if (forced) return 30;
  if (category === 'dub') {
    if (dubtitle) return 0;
    if (sub.lang === 'en-sdh' || sub.lang === 'en-ai') return 1;
    return 2;
  }
  if (dubtitle) return 20;
  if (sub.lang === 'en' || sub.lang === 'en-sdh') return 0;
  return 1;
}

/** Pick the English track that matches sub vs dub playback. */
export function pickDefaultSubtitle(
  subtitles: Subtitle[],
  category: AudioCategory = 'sub'
): Subtitle | undefined {
  if (!subtitles.length) return undefined;
  const english = subtitles.filter(isEnglishSubtitle);
  if (!english.length) return subtitles[0];
  return [...english].sort((a, b) => englishRank(a, category) - englishRank(b, category))[0];
}

export function hasUsableEnglishSubtitle(subtitles: Subtitle[]): boolean {
  return subtitles.some((sub) => isEnglishSubtitle(sub) && !isForcedSubtitle(sub));
}
