import 'server-only';

import { seedMembers, type Member } from '@/lib/family';
import { readFamilyMembers } from '@/lib/firebase/cached-members';

export async function loadFamilyMembers(): Promise<Member[]> {
  try {
    return await readFamilyMembers();
  } catch {
    // The demo data remains the server-side fallback when Admin Firebase is unavailable.
    return seedMembers;
  }
}
