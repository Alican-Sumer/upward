import { createHash } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import type { Firestore } from 'firebase-admin/firestore';

export async function spendRequestBudget(
  db: Firestore,
  surface: string,
  subject: { uid: string } | { ip: string },
  limit: number,
) {
  const now = Date.now();
  const window = Math.floor(now / 60_000);
  const ref = 'uid' in subject
    ? db.doc(`users/${subject.uid}/requestBudgets/${surface}`)
    : db.doc(`publicRequestBudgets/${createHash('sha256').update(surface).update(':').update(subject.ip).digest('hex')}`);

  await db.runTransaction(async (transaction) => {
    const current = await transaction.get(ref);
    const count = current.get('window') === window ? Number(current.get('count')) : 0;
    if (count >= limit) throw new HttpsError('resource-exhausted', 'Too many requests. Try again in a minute.');
    transaction.set(ref, { window, count: count + 1, expiresAt: new Date(now + 60 * 60_000) });
  });
}
