import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';

export async function POST(req: NextRequest) {
  try {
    if (!adminDb) {
      return NextResponse.json({ error: 'Database unavailable' }, { status: 500 });
    }

    const body = await req.json().catch(() => ({}));
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const orgId = typeof body?.orgId === 'string' && body.orgId.trim() ? body.orgId.trim() : 'egerton';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: 'Please enter a valid email address.' },
        { status: 400 }
      );
    }

    const subId = `${orgId}_${Buffer.from(email).toString('base64url').slice(0, 64)}`;
    await adminDb
      .collection('newsletterSubscribers')
      .doc(subId)
      .set(
        {
          orgId,
          email,
          source: typeof body?.source === 'string' ? body.source : 'blog',
          status: 'subscribed',
          subscribedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

    return NextResponse.json({
      success: true,
      message: 'Subscribed! Check your inbox before upcoming weekend rides.',
    });
  } catch (err: any) {
    console.error('[API /newsletter Error]:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to save subscription.' },
      { status: 500 }
    );
  }
}
