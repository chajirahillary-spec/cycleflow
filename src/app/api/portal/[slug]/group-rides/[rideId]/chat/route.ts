import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';

async function getBusinessId(slug: string): Promise<string | null> {
  if (!adminDb) return null;
  let doc = await adminDb.collection('businesses').doc(slug).get();
  if (!doc.exists) {
    const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
    if (snap.empty) return null;
    doc = snap.docs[0];
  }
  const data = doc.data()!;
  if (!data.portalEnabled && !data.settings?.portal?.enabled) return null;
  return doc.id;
}

export async function GET(req: Request, ctx: { params: Promise<{ slug: string; rideId: string }> }) {
  const { slug, rideId } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

  const businessId = await getBusinessId(slug);
  if (!businessId) return NextResponse.json({ error: 'Not found or portal disabled' }, { status: 404 });

  try {
    let messagesSnap: FirebaseFirestore.QuerySnapshot;
    try {
      messagesSnap = await adminDb.collection('groupRideMessages')
        .where('groupRideId', '==', rideId)
        .orderBy('createdAt', 'desc')
        .limit(100)
        .get();
    } catch {
      messagesSnap = await adminDb.collection('groupRideMessages')
        .where('groupRideId', '==', rideId)
        .limit(100)
        .get();
    }

    const messages = messagesSnap.docs.map((doc) => {
      const d = doc.data();
      return {
        id: doc.id,
        groupRideId: d.groupRideId,
        senderPhone: d.senderPhone,
        senderName: d.senderName,
        senderRole: d.senderRole || 'MEMBER',
        message: d.message,
        isAnnouncement: Boolean(d.isAnnouncement),
        createdAt: d.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
      };
    }).reverse().sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    return NextResponse.json({ messages });
  } catch (err: unknown) {
    console.error('Group ride chat GET error:', err);
    return NextResponse.json({ error: 'Failed to fetch messages' }, { status: 500 });
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ slug: string; rideId: string }> }) {
  const { slug, rideId } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

  const businessId = await getBusinessId(slug);
  if (!businessId) return NextResponse.json({ error: 'Not found or portal disabled' }, { status: 404 });

  try {
    const body = await req.json();
    const { senderPhone, senderName, message, isAnnouncement } = body;

    if (!senderPhone || !message || !message.trim()) {
      return NextResponse.json({ error: 'Message content and sender phone are required' }, { status: 400 });
    }

    // Verify sender is active member
    const memberDoc = await adminDb.collection('groupRideMembers').doc(`${rideId}_${senderPhone}`).get();
    if (!memberDoc.exists || memberDoc.data()?.status !== 'ACTIVE') {
      return NextResponse.json({ error: 'Only active members of this ride can post messages.' }, { status: 403 });
    }

    const memberData = memberDoc.data()!;
    const userRole = memberData.role || 'MEMBER';
    const canAnnounce = isAnnouncement && (userRole === 'ORGANIZER' || userRole === 'LEADER');

    const msgRef = await adminDb.collection('groupRideMessages').add({
      groupRideId: rideId,
      businessId,
      senderPhone,
      senderName: senderName || memberData.customerName || 'Rider',
      senderRole: userRole,
      message: message.trim(),
      isAnnouncement: Boolean(canAnnounce),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      messageId: msgRef.id,
      isAnnouncement: Boolean(canAnnounce),
    });
  } catch (err: unknown) {
    console.error('Group ride chat POST error:', err);
    return NextResponse.json({ error: 'Failed to send message' }, { status: 500 });
  }
}
