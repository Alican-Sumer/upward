// The server's backstop for the word filter (shared/moderation.ts). The app refuses posts and
// comments with blocked words before writing them, but they're written straight to Firestore,
// so anything that gets past an older or altered app is masked with asterisks here.
// Names and usernames don't need this: only the callables write those, and they refuse.

import { getApps, initializeApp } from 'firebase-admin/app';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { censorText, hasBlockedWords } from '../../shared/moderation';

const REGION = 'us-east4';

if (getApps().length === 0) initializeApp();

const POST_TEXT_FIELDS = ['title', 'caption', 'place'] as const;

/** Masks blocked words in a post's title, caption, place and card routine name. */
export const moderatePost = onDocumentWritten(
  { document: 'posts/{postId}', region: REGION },
  async (event) => {
    const after = event.data?.after;
    if (!after?.exists) return;
    const data = after.data() ?? {};
    const changes: Record<string, string> = {};
    for (const field of POST_TEXT_FIELDS) {
      const value = data[field];
      if (typeof value === 'string' && hasBlockedWords(value)) changes[field] = censorText(value);
    }
    const routine = data.card?.routine;
    if (typeof routine === 'string' && hasBlockedWords(routine)) {
      changes['card.routine'] = censorText(routine);
    }
    if (Object.keys(changes).length === 0) return;
    try {
      // The masked text no longer matches, so this write doesn't trigger another one.
      await after.ref.update(changes);
    } catch (error) {
      console.error('moderatePost failed', event.params.postId, error);
    }
  },
);

/** Masks blocked words in a new comment. */
export const moderateComment = onDocumentCreated(
  { document: 'posts/{postId}/comments/{commentId}', region: REGION },
  async (event) => {
    const text = event.data?.get('text');
    if (typeof text !== 'string' || !hasBlockedWords(text)) return;
    try {
      await event.data!.ref.update({ text: censorText(text) });
    } catch (error) {
      // Deleted in the meantime: nothing to mask.
      console.error('moderateComment failed', event.params.commentId, error);
    }
  },
);
