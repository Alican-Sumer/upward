// Checks images members pick (profile photos, share-card backgrounds) with Google Cloud Vision
// SafeSearch before the app uses them.
//
// Production: calls the Vision REST API with the functions' own service account, so the Cloud
// Vision API must be enabled on the project. If Vision can't be reached the image is refused
// ("try again"): nothing unchecked gets through.
// Emulator: calls a stand-in at VISION_ENDPOINT (default http://127.0.0.1:8786, see
// tests/support/visionMock.ts). When no stand-in is running the image is allowed, so local
// development works without Google credentials.

import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { isRecord } from '../../shared/contracts';
import { DEFAULT_AVATARS } from '../../shared/defaultAvatars';
import {
  IMAGE_BLOCKED_MESSAGE,
  IMAGE_CHECK_LIMIT,
  IMAGE_LIMIT_MESSAGE,
  IMAGE_MAX_BASE64,
  IMAGE_UNCHECKED_MESSAGE,
  safeSearchVerdict,
  type SafeSearch,
} from '../../shared/imageSafety';

const REGION = 'us-east4';
const VISION_URL = 'https://vision.googleapis.com/v1/images:annotate';
const EMULATOR_VISION_URL = 'http://127.0.0.1:8786/v1/images:annotate';
const CHECK_WINDOW_MS = 60 * 60 * 1000;
const VISION_TIMEOUT_MS = 10_000;

const app = getApps()[0] ?? initializeApp();
const db = getFirestore(app);

const isEmulator = () => process.env.FUNCTIONS_EMULATOR === 'true';
const DEFAULT_PHOTOS = new Set(DEFAULT_AVATARS.map((avatar) => avatar.photo));

export type Screening = { allowed: true } | { allowed: false; reason: 'blocked' | 'unchecked' };

async function annotate(base64: string): Promise<SafeSearch> {
  const emulator = isEmulator();
  const url = emulator ? process.env.VISION_ENDPOINT || EMULATOR_VISION_URL : VISION_URL;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!emulator) {
    const token = await applicationDefault().getAccessToken();
    headers.Authorization = `Bearer ${token.access_token}`;
  }
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      requests: [{ image: { content: base64 }, features: [{ type: 'SAFE_SEARCH_DETECTION' }] }],
    }),
    signal: AbortSignal.timeout(VISION_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Vision answered ${response.status}`);
  const body = (await response.json()) as {
    responses?: { safeSearchAnnotation?: SafeSearch; error?: { message?: string } }[];
  };
  const first = body.responses?.[0];
  if (first?.error) throw new Error(`Vision error: ${first.error.message ?? 'unknown'}`);
  if (!first?.safeSearchAnnotation) throw new Error('Vision returned no SafeSearch result');
  return first.safeSearchAnnotation;
}

/** Whether no stand-in for Vision is running (emulator only). */
function isNoStandIn(error: unknown) {
  const cause = (error as { cause?: { code?: string } })?.cause;
  return isEmulator() && !process.env.VISION_ENDPOINT && cause?.code === 'ECONNREFUSED';
}

/** Checks a base64 JPEG (no data: prefix) with SafeSearch. The default avatars always pass. */
export async function screenImage(base64: string): Promise<Screening> {
  if (DEFAULT_PHOTOS.has(`data:image/jpeg;base64,${base64}`)) return { allowed: true };
  try {
    const verdict = safeSearchVerdict(await annotate(base64));
    return verdict === 'allowed' ? { allowed: true } : { allowed: false, reason: 'blocked' };
  } catch (error) {
    if (isNoStandIn(error)) {
      console.warn('No Vision stand-in on the emulator; allowing the image unchecked.');
      return { allowed: true };
    }
    console.error('SafeSearch check failed', error);
    return { allowed: false, reason: 'unchecked' };
  }
}

/** Counts a check against the member's hourly allowance, or refuses when it's used up. */
async function spendCheck(uid: string) {
  const ref = db.doc(`imageChecks/${uid}`);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const now = Date.now();
    const start = Number(snapshot.get('windowStart') ?? 0);
    const count = Number(snapshot.get('count') ?? 0);
    if (now - start >= CHECK_WINDOW_MS) {
      transaction.set(ref, { windowStart: now, count: 1 });
      return;
    }
    if (count >= IMAGE_CHECK_LIMIT) throw new HttpsError('resource-exhausted', IMAGE_LIMIT_MESSAGE);
    transaction.update(ref, { count: count + 1 });
  });
}

/** Throws the HttpsError a refused image should give a caller. */
export function refuseImage(screening: Screening): void {
  if (screening.allowed) return;
  if (screening.reason === 'blocked')
    throw new HttpsError('invalid-argument', IMAGE_BLOCKED_MESSAGE);
  throw new HttpsError('aborted', IMAGE_UNCHECKED_MESSAGE);
}

/** Screens a profile photo data URI for updateProfile, spending one check. */
export async function screenProfilePhoto(uid: string, photo: string) {
  if (DEFAULT_PHOTOS.has(photo)) return;
  await spendCheck(uid);
  refuseImage(await screenImage(photo.slice(photo.indexOf(',') + 1)));
}

/**
 * Checks an image the member picked, before the app uses it (share-card backgrounds, profile
 * photos before saving).
 *
 * Input: { image: string } — a base64 JPEG, with or without a data: prefix, at most
 * IMAGE_MAX_BASE64 characters.
 * Returns: { allowed: true }.
 * Errors: invalid-argument (unreadable, or SafeSearch flagged it: IMAGE_BLOCKED_MESSAGE),
 * aborted (couldn't be checked; try again), resource-exhausted (too many checks this hour).
 */
export const checkImage = onCall({ region: REGION, timeoutSeconds: 30 }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  const raw = isRecord(request.data) ? request.data.image : undefined;
  if (typeof raw !== 'string')
    throw new HttpsError('invalid-argument', 'The image could not be read.');
  const base64 = raw.startsWith('data:') ? raw.slice(raw.indexOf(',') + 1) : raw;
  if (!base64 || base64.length > IMAGE_MAX_BASE64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new HttpsError('invalid-argument', 'The image could not be read.');
  }
  await spendCheck(uid);
  refuseImage(await screenImage(base64));
  return { allowed: true };
});
