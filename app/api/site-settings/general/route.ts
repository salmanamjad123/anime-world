/**
 * GET /api/site-settings/general — public site flags.
 * Short CDN cache so every page view does not open a Firestore read.
 */

import { cachedJson, uncachedJson } from '@/lib/http-cache';
import { getAdminFirestore } from '@/lib/firebase/admin';
import {
  readSiteGeneralSettings,
  toPublicGeneralSettings,
} from '@/lib/site-settings-general';
import { noteFirestoreError } from '@/lib/firebase/quota';

function defaults() {
  return { showMirrorLink: false };
}

export async function GET() {
  const db = getAdminFirestore();
  if (!db) {
    return cachedJson(defaults(), 60);
  }

  try {
    const settings = await readSiteGeneralSettings(db);
    return cachedJson(toPublicGeneralSettings(settings), 60);
  } catch (e) {
    noteFirestoreError(e);
    console.error('[site-settings/general]', e);
    return uncachedJson(defaults(), 200);
  }
}
