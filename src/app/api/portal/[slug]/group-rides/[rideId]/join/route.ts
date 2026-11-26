import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { prepareCustomerResolutionInTx, commitCustomerResolutionInTx } from '@/lib/customerResolver';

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

export async function POST(req: Request, ctx: { params: Promise<{ slug: string; rideId: string }> }) {
  const { slug, rideId } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

  const businessId = await getBusinessId(slug);
  if (!businessId) return NextResponse.json({ error: 'Not found or portal disabled' }, { status: 404 });

  try {
    const body = await req.json();
    const { customerPhone, customerName, safetyGuidelineVersion } = body;

    if (!customerPhone || !customerName) {
      return NextResponse.json({ error: 'Customer phone and name are required' }, { status: 400 });
    }

    const rideRef = adminDb.collection('groupRides').doc(rideId);
    const rideSnap = await rideRef.get();

    if (!rideSnap.exists || rideSnap.data()?.businessId !== businessId) {
      return NextResponse.json({ error: 'Ride not found' }, { status: 404 });
    }

    const rideData = rideSnap.data()!;

    if (rideData.status === 'COMPLETED' || rideData.status === 'CANCELLED') {
      return NextResponse.json({ error: `Cannot join a ride that is ${rideData.status.toLowerCase()}` }, { status: 400 });
    }

    // Verify active safety guidelines version
    const safetyDoc = await adminDb.collection('safetyGuidelines').doc('groupRide').get();
    const activeSafetyVersion = safetyDoc.exists ? (safetyDoc.data()?.version || 1) : 1;

    if (!safetyGuidelineVersion || Number(safetyGuidelineVersion) < activeSafetyVersion) {
      return NextResponse.json({
        error: `Please review and acknowledge the latest Safety Guidelines (v${activeSafetyVersion}) to join this ride.`,
        requiredVersion: activeSafetyVersion,
      }, { status: 400 });
    }

    // ── 1-GROUP-AT-A-TIME RULE ENFORCEMENT ───────────────────────────────────
    const memberId = `${rideId}_${customerPhone}`;
    const activeMemberQuery = await adminDb.collection('groupRideMembers')
      .where('businessId', '==', businessId)
      .where('customerPhone', '==', customerPhone)
      .where('status', '==', 'ACTIVE')
      .get();

    for (const doc of activeMemberQuery.docs) {
      if (doc.data().groupRideId === rideId) {
        return NextResponse.json({ message: "You are already a member of this ride!" });
      }

      const otherRideDoc = await adminDb.collection('groupRides').doc(doc.data().groupRideId).get();
      if (otherRideDoc.exists) {
        const otherStatus = otherRideDoc.data()?.status;
        if (['PUBLISHED', 'FULL', 'IN_PROGRESS'].includes(otherStatus)) {
          return NextResponse.json({
            error: `1-Group-At-A-Time Rule: You are already registered for an upcoming ride ("${otherRideDoc.data()?.title}"). You can only join one active group ride at a time.`,
            conflictingRideId: otherRideDoc.id,
            conflictingRideTitle: otherRideDoc.data()?.title,
          }, { status: 409 });
        }
      }
    }

    // ── CAPACITY CHECK & TRANSACTION ─────────────────────────────────────────
    await adminDb.runTransaction(async (transaction) => {
      const currentRideDoc = await transaction.get(rideRef);
      if (!currentRideDoc.exists) throw new Error('Ride no longer exists.');

      const rData = currentRideDoc.data()!;
      const maxParticipants = rData.maxParticipants || 20;

      // Count active members
      const activeMembersSnap = await transaction.get(
        adminDb!.collection('groupRideMembers')
          .where('groupRideId', '==', rideId)
          .where('status', '==', 'ACTIVE')
      );

      const currentCount = activeMembersSnap.docs.length;
      if (currentCount >= maxParticipants) {
        throw new Error('This group ride has reached maximum capacity.');
      }

      const memberRef = adminDb!.collection('groupRideMembers').doc(memberId);
      const [memberSnap, customerCandidate] = await Promise.all([
        transaction.get(memberRef),
        prepareCustomerResolutionInTx(transaction, businessId, customerPhone),
      ]);

      const resolvedCustomer = commitCustomerResolutionInTx(transaction, customerCandidate, {
        businessId,
        phone: customerPhone,
        name: customerName,
      });

      const isOrganizer = rData.organizerPhone === customerPhone;

      if (memberSnap.exists) {
        transaction.update(memberRef, {
          status: 'ACTIVE',
          customerId: resolvedCustomer.customerId,
          customerName,
          safetyGuidelineVersion: Number(safetyGuidelineVersion),
          safetyAcknowledgedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        transaction.set(memberRef, {
          id: memberId,
          groupRideId: rideId,
          businessId,
          customerId: resolvedCustomer.customerId,
          customerPhone: resolvedCustomer.localPhone || customerPhone,
          canonicalCustomerPhone: resolvedCustomer.canonicalPhone || null,
          customerName,
          role: isOrganizer ? 'ORGANIZER' : 'MEMBER',
          status: 'ACTIVE',
          safetyGuidelineVersion: Number(safetyGuidelineVersion),
          safetyAcknowledgedAt: FieldValue.serverTimestamp(),
          joinedAt: FieldValue.serverTimestamp(),
        });
      }

      const newCount = currentCount + 1;
      const newStatus = newCount >= maxParticipants ? 'FULL' : (rData.status === 'FULL' ? 'PUBLISHED' : rData.status);

      transaction.update(rideRef, {
        currentParticipantsCount: newCount,
        status: newStatus,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Post chat entry
      const chatDocRef = adminDb!.collection('groupRideMessages').doc();
      transaction.set(chatDocRef, {
        id: chatDocRef.id,
        groupRideId: rideId,
        businessId,
        senderPhone: 'SYSTEM',
        senderName: 'Cycleflow Bot',
        message: `👋 ${customerName} has joined the ride!`,
        isAnnouncement: false,
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({
      success: true,
      message: "You've successfully joined the group ride!",
    });
  } catch (err: unknown) {
    console.error('Group ride join POST error:', err);
    return NextResponse.json({
      error: err instanceof Error ? err.message : 'Failed to join ride'
    }, { status: 400 });
  }
}
