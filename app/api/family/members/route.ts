import { NextResponse } from 'next/server';
import { readFamilyMembers } from '@/lib/firebase/cached-members';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  try {
    return NextResponse.json(
      { members: await readFamilyMembers() },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.warn('[family] Members could not be read', {
      reason: (error as { code?: unknown }).code ?? 'unknown',
    });
    return NextResponse.json(
      { message: 'Không thể tải gia phả.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
