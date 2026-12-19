import 'server-only';

import { unstable_cache } from 'next/cache';
import { compareSiblingOrder, type Member } from '@/lib/family';
import { getFirebaseAdminServices } from './admin';
import { firebaseFamilyId } from './config';
import { firestoreMember } from './firestore';

export const FAMILY_MEMBERS_TAG = 'family-members';

async function withinTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Firebase Admin timed out.')), timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

/**
 * Firestore charges one read for every record, so visitors share one copy.
 * Saving a record clears it; the hour only covers edits made elsewhere.
 * A failed read throws, which keeps the previous copy instead of storing it.
 */
export const readFamilyMembers = unstable_cache(
  async (): Promise<Member[]> => {
    const { db } = getFirebaseAdminServices();
    const snapshot = await withinTimeout(
      db
        .collection('families')
        .doc(process.env.FIREBASE_FAMILY_ID?.trim() || firebaseFamilyId)
        .collection('members')
        .get(),
      5_000,
    );
    const members = snapshot.docs
      .map((document) => firestoreMember(document.id, document.data() as never))
      .filter((member): member is Member => Boolean(member))
      .sort((a, b) => a.generation - b.generation || compareSiblingOrder(a, b));
    if (!members.length) throw new Error('No family members in Firestore.');
    return members;
  },
  ['family-members-v1'],
  { tags: [FAMILY_MEMBERS_TAG], revalidate: 3600 },
);
