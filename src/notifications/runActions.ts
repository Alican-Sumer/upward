// Carries out a notification intent (./actions) with the app's own functions: follows from
// src/backend/social.ts, the mute callable from src/backend/push.ts, the rest timer and the
// reminder snooze. Anything that needs a screen asks PushProvider to open it.

import { muteFriendToday, pushUrlToPath } from '../backend/push';
import { getFirebaseServices } from '../backend/firebase';
import { acceptFollower, addComment, loadProfile, removeFollower, requestFollow } from '../backend/social';
import { resolveResponse, type Intent, type ResponseLike } from './actions';
import { endOfLocalDay } from './dates';
import { LOCAL_IDS } from './ids';
import { dismissPresented, scheduleNote } from './local';
import { muteFriendLocally } from './mutes';
import { snoozeOf } from './reminder';
import { handleAddRest, handleStartSet } from './restOver';
import { requestOpen } from './store';

const myUid = () => getFirebaseServices().auth.currentUser?.uid ?? null;

/**
 * Runs `intent`. `context` is the notification the action came from (for the snooze copy and
 * the rest timer's details). Failures fall back to opening the screen, so nothing is lost.
 */
export async function runIntent(
  intent: Intent,
  context: { identifier?: string; title?: string | null; body?: string | null; data?: Record<string, unknown> | null } = {},
): Promise<void> {
  const uid = myUid();
  const fallback = (path: string | undefined) => {
    if (path) requestOpen(path);
  };
  try {
    switch (intent.type) {
      case 'open':
        requestOpen(intent.path);
        return;
      case 'acceptFollow':
        if (!uid) return fallback(intent.path);
        await acceptFollower(uid, intent.uid);
        return;
      case 'declineFollow':
        if (!uid) return;
        await removeFollower(uid, intent.uid);
        return;
      case 'followBack':
        if (!uid) return fallback(intent.path);
        await requestFollow(uid, intent.uid);
        return;
      case 'reply': {
        if (!uid) return fallback(intent.path);
        const me = await loadProfile(uid).catch(() => null);
        await addComment(uid, me?.displayName || 'Upward member', intent.postId, intent.text);
        return;
      }
      case 'muteFriend': {
        const until = endOfLocalDay(new Date());
        await muteFriendLocally(intent.uid, until);
        await muteFriendToday(intent.uid, until);
        return;
      }
      case 'snooze':
        await scheduleNote(
          snoozeOf({ title: context.title ?? 'Today’s workout is ready', body: context.body ?? '' }, Date.now()),
        );
        if (context.identifier) await dismissPresented(context.identifier);
        return;
      case 'restStartSet':
        await handleStartSet();
        requestOpen('/workout');
        return;
      case 'restAdd30':
        await handleAddRest(context.data);
        return;
      case 'none':
        return;
    }
  } catch (error) {
    console.warn(`Could not run the notification action ${intent.type}`, error);
    if ('path' in intent) fallback(intent.path);
  }
}

/** Handles a notification response (a tap or a button), at most once per response. */
const handled = new Set<string>();

export async function handleResponse(response: {
  actionIdentifier: string;
  userText?: string;
  notification: {
    date?: number;
    request: {
      identifier: string;
      content: { title: string | null; body: string | null; data?: Record<string, unknown>; categoryIdentifier?: string | null };
    };
  };
}) {
  const { request } = response.notification;
  const key = `${request.identifier}:${response.actionIdentifier}:${response.notification.date ?? ''}`;
  if (handled.has(key)) return;
  handled.add(key);
  const like: ResponseLike = {
    actionIdentifier: response.actionIdentifier,
    userText: response.userText ?? null,
    categoryIdentifier: request.content.categoryIdentifier ?? null,
    data: request.content.data ?? null,
  };
  const intent = resolveResponse(like, pushUrlToPath);
  await runIntent(intent, {
    identifier: request.identifier,
    title: request.content.title,
    body: request.content.body,
    data: request.content.data ?? null,
  });
  // A rest-over response means the alert is done with.
  if (request.identifier === LOCAL_IDS.restOver && intent.type === 'none') await dismissPresented(LOCAL_IDS.restOver);
}
