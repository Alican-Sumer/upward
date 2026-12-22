// Asks the `checkImage` Cloud Function (functions/src/imageSafety.ts) whether a picked photo is
// safe to use, before the app shows it as a profile photo or a share-card background.

import { FirebaseError } from 'firebase/app';
import { httpsCallable } from 'firebase/functions';

import { IMAGE_UNCHECKED_MESSAGE } from '../../shared/imageSafety';
import { readableMessage } from './callableError';
import { getFirebaseServices } from './firebase';

export {
  IMAGE_BLOCKED_MESSAGE,
  IMAGE_LIMIT_MESSAGE,
  IMAGE_UNCHECKED_MESSAGE,
} from '../../shared/imageSafety';

export type ImageCheck = { ok: true } | { ok: false; message: string };

/** Checks a base64 JPEG (with or without a data: prefix). Never throws. */
export async function checkImage(image: string): Promise<ImageCheck> {
  try {
    await httpsCallable<{ image: string }, { allowed: boolean }>(
      getFirebaseServices().functions,
      'checkImage',
    )({ image });
    return { ok: true };
  } catch (error) {
    if (
      error instanceof FirebaseError &&
      ['functions/invalid-argument', 'functions/aborted', 'functions/resource-exhausted'].includes(
        error.code,
      ) &&
      error.message
    ) {
      return { ok: false, message: readableMessage(error.message) };
    }
    console.warn('Could not check the image', error);
    return { ok: false, message: IMAGE_UNCHECKED_MESSAGE };
  }
}
