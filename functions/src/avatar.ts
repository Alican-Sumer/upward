/**
 * Members' profile photos for iOS notifications. Photos live only as data URIs in
 * `profiles/{uid}.photo` (256 px JPEGs, see shared/defaultAvatars.ts), which a device can't
 * read without signing in. The Notification Service Extension that turns a person's push into
 * a communication notification (plugins/withNotificationService.js) can't sign in either, so
 * each person-sent push carries a short-lived signed link to this function instead:
 *
 *   GET /avatar?uid=<uid>&exp=<epoch seconds>[&to=<recipient uid>]&sig=<sig>
 *   sig = base64url(HMAC-SHA256(key, "<uid>.<exp>"))            (no `to`)
 *       = base64url(HMAC-SHA256(key, "<uid>.<exp>.<to>"))       (with `to`, what pushes use)
 *
 * It answers the photo as image/jpeg (or png), 403 for a bad or expired signature and 404 when
 * there's no photo, the member is deleting their account or has social turned off, or (with
 * `to`) either of the two has blocked the other since the push was sent.
 *
 * The HMAC key is the `AVATAR_URL_SECRET` secret. Production: run
 *   firebase functions:secrets:set AVATAR_URL_SECRET   (any long random string, e.g. `openssl rand -base64 48`)
 * before deploying. In the emulator it comes from functions/.secret.local (gitignored), falling
 * back to a fixed dev value, so tests can sign links too.
 *
 * Links have to be reachable from the phone: production builds them from the deployed region
 * URL; the emulator from `AVATAR_EMULATOR_HOST` (functions/.env.local, gitignored; e.g. your
 * Mac's LAN IP for a physical device), defaulting to 127.0.0.1, which the iOS Simulator reaches.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { onRequest } from 'firebase-functions/v2/https';

const REGION = 'us-east4';
/** How long a link in a push stays valid: long enough for a notification someone opens later. */
export const AVATAR_URL_TTL_SECONDS = 7 * 24 * 60 * 60;
/** The signing key in the emulator when functions/.secret.local doesn't set one. */
export const DEV_AVATAR_SECRET = 'upward-dev-avatar-secret';
const UID_FORMAT = /^[A-Za-z0-9_-]{1,128}$/;

export const avatarSecret = defineSecret('AVATAR_URL_SECRET');

const isEmulator = () => process.env.FUNCTIONS_EMULATOR === 'true';

/** The HMAC key, or '' when production has none set (then no links are made). */
export function avatarSigningKey(): string {
  const value = process.env.AVATAR_URL_SECRET;
  if (value) return value;
  return isEmulator() ? DEV_AVATAR_SECRET : '';
}

// --- Pure helpers (unit-tested in tests/unit/avatar-url.test.ts) ----------------------------------

export function signAvatar(uid: string, exp: number, key: string, to?: string): string {
  return createHmac('sha256', key).update(to ? `${uid}.${exp}.${to}` : `${uid}.${exp}`).digest('base64url');
}

export type AvatarCheck = 'ok' | 'invalid' | 'expired';

/** Whether a link's `uid`, `exp` (epoch seconds) and `sig` were signed with `key` and are still valid. */
export function verifyAvatar(
  uid: unknown,
  exp: unknown,
  sig: unknown,
  key: string,
  nowSeconds: number,
  to?: unknown,
): AvatarCheck {
  if (!key || typeof uid !== 'string' || !UID_FORMAT.test(uid)) return 'invalid';
  if (typeof exp !== 'string' || !/^\d{1,12}$/.test(exp) || typeof sig !== 'string' || !sig) return 'invalid';
  if (to !== undefined && (typeof to !== 'string' || !UID_FORMAT.test(to))) return 'invalid';
  const expected = Buffer.from(signAvatar(uid, Number(exp), key, to as string | undefined));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return 'invalid';
  return Number(exp) < nowSeconds ? 'expired' : 'ok';
}

/** Where the avatar function is served from (no trailing slash). */
export function avatarBaseUrl(env: Record<string, string | undefined>): string {
  const project = env.GCLOUD_PROJECT || env.GCP_PROJECT || 'demo-upward';
  if (env.FUNCTIONS_EMULATOR === 'true') {
    const host = (env.AVATAR_EMULATOR_HOST || '127.0.0.1').trim();
    const port = (env.AVATAR_EMULATOR_PORT || '5001').trim();
    return `http://${host}:${port}/${project}/${REGION}/avatar`;
  }
  return `https://${REGION}-${project}.cloudfunctions.net/avatar`;
}

/** A signed link to `uid`'s photo for recipient `to` (optional), valid until `nowSeconds` + 7 days. */
export function buildAvatarUrl(uid: string, base: string, key: string, nowSeconds: number, to?: string): string {
  const exp = Math.floor(nowSeconds) + AVATAR_URL_TTL_SECONDS;
  const sig = signAvatar(uid, exp, key, to);
  const recipient = to ? `&to=${encodeURIComponent(to)}` : '';
  return `${base}?uid=${encodeURIComponent(uid)}&exp=${exp}${recipient}&sig=${sig}`;
}

/** A link for `recipientUid`'s push from `uid`, or null when links can't be signed (no secret set). */
export function avatarUrlFor(uid: string, recipientUid?: string): string | null {
  const key = avatarSigningKey();
  if (!key || !UID_FORMAT.test(uid) || (recipientUid !== undefined && !UID_FORMAT.test(recipientUid))) return null;
  return buildAvatarUrl(uid, avatarBaseUrl(process.env), key, Date.now() / 1000, recipientUid);
}

/** A stored photo (data URI) as bytes and a content type, or null if it isn't one. */
export function decodePhoto(photo: unknown): { type: string; bytes: Buffer } | null {
  if (typeof photo !== 'string') return null;
  const match = /^data:(image\/(?:jpeg|jpg|png));base64,([A-Za-z0-9+/=\s]+)$/.exec(photo);
  if (!match) return null;
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length === 0) return null;
  return { type: match[1] === 'image/jpg' ? 'image/jpeg' : match[1], bytes };
}

// --- The function --------------------------------------------------------------------------------

const app = getApps()[0] ?? initializeApp();
const db = getFirestore(app);

export const avatar = onRequest(
  { region: REGION, secrets: [avatarSecret], cors: false, timeoutSeconds: 10, memory: '256MiB' },
  async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.status(405).set('Allow', 'GET, HEAD').send('Method not allowed');
      return;
    }
    const { uid, exp, sig, to } = request.query;
    const check = verifyAvatar(uid, exp, sig, avatarSigningKey(), Date.now() / 1000, to);
    if (check !== 'ok') {
      response.status(403).set('Cache-Control', 'no-store').send(check === 'expired' ? 'Link expired' : 'Forbidden');
      return;
    }
    const member = uid as string;
    const recipient = typeof to === 'string' ? to : null;
    try {
      const [profile, deleting, ...blocks] = await Promise.all([
        db.doc(`profiles/${member}`).get(),
        db.doc(`deletingAccounts/${member}`).get(),
        ...(recipient
          ? [db.doc(`blocks/${recipient}_${member}`).get(), db.doc(`blocks/${member}_${recipient}`).get()]
          : []),
      ]);
      const blocked = blocks.some((block) => block.exists);
      const photo = profile.exists && !deleting.exists && !blocked && profile.get('socialEnabled') !== false
        ? decodePhoto(profile.get('photo'))
        : null;
      if (!photo) {
        response.status(404).set('Cache-Control', 'no-store').send('Not found');
        return;
      }
      response
        .status(200)
        .set('Content-Type', photo.type)
        .set('Cache-Control', 'private, max-age=300')
        .set('X-Content-Type-Options', 'nosniff')
        .send(request.method === 'HEAD' ? '' : photo.bytes);
    } catch (error) {
      console.error('avatar failed', error);
      response.status(500).set('Cache-Control', 'no-store').send('Error');
    }
  },
);
