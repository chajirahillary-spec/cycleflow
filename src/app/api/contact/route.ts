import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';

export async function POST(req: NextRequest) {
  try {
    if (!adminDb) {
      return NextResponse.json({ error: 'Database unavailable' }, { status: 500 });
    }

    const body = await req.json().catch(() => ({}));
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const businessName = typeof body?.businessName === 'string' ? body.businessName.trim() : '';
    const fleetSize = typeof body?.fleetSize === 'string' ? body.fleetSize.trim() : '';
    const message = typeof body?.message === 'string' ? body.message.trim() : '';

    if (!name || !email || !message) {
      return NextResponse.json(
        { error: 'Name, email, and message are required.' },
        { status: 400 }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Please provide a valid email address.' }, { status: 400 });
    }

    const docRef = adminDb.collection('contactInquiries').doc();
    await docRef.set({
      id: docRef.id,
      name,
      email,
      businessName,
      fleetSize,
      message,
      status: 'new',
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      inquiryId: docRef.id,
      message: 'Inquiry received! Our team will respond shortly.',
    });
  } catch (err: any) {
    console.error('[API /contact Error]:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to submit inquiry.' },
      { status: 500 }
    );
  }
}
