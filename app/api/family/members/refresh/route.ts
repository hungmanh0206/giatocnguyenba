import { revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';
import { FAMILY_MEMBERS_TAG } from '@/lib/firebase/cached-members';
import { galleryErrorStatus, requireSuperAdmin } from '@/lib/gallery/server';

export const runtime = 'nodejs';

/** Called after an edit, so that visitors see it on their next page load. */
export async function POST(request: Request) {
  try {
    await requireSuperAdmin(request);
  } catch (error) {
    return NextResponse.json(
      { message: 'Không có quyền làm mới gia phả.' },
      { status: galleryErrorStatus(error) },
    );
  }
  revalidateTag(FAMILY_MEMBERS_TAG, { expire: 0 });
  return NextResponse.json({ refreshed: true });
}
