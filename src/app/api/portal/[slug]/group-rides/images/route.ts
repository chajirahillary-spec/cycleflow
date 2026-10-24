import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';

const INITIAL_DEFAULT_IMAGES = [
  {
    imageUrl: 'https://images.unsplash.com/photo-1544197150-b99a580bb7a8?auto=format&fit=crop&w=1200&q=80',
    category: 'trails',
    name: 'Forest Trail Pathway',
    isActive: true,
  },
  {
    imageUrl: 'https://images.unsplash.com/photo-1517649763962-0c623266ddc0?auto=format&fit=crop&w=1200&q=80',
    category: 'cycling',
    name: 'Peloton Sunrise Ride',
    isActive: true,
  },
  {
    imageUrl: 'https://images.unsplash.com/photo-1474962558142-9ca83af74bb7?auto=format&fit=crop&w=1200&q=80',
    category: 'nature',
    name: 'Acacia Countryside View',
    isActive: true,
  },
  {
    imageUrl: 'https://images.unsplash.com/photo-1485965120184-e220f721d03e?auto=format&fit=crop&w=1200&q=80',
    category: 'outdoors',
    name: 'Mountain Gravel Crossing',
    isActive: true,
  },
  {
    imageUrl: 'https://images.unsplash.com/photo-1502680390469-be75c86b636f?auto=format&fit=crop&w=1200&q=80',
    category: 'landscape',
    name: 'Rift Valley Panorama',
    isActive: true,
  },
];

export async function GET(req: NextRequest) {
  try {
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const snap = await adminDb.collection('groupRideDefaultImages').get();
    let images = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

    // If empty, initialize default set
    if (images.length === 0) {
      const batch = adminDb.batch();
      for (let i = 0; i < INITIAL_DEFAULT_IMAGES.length; i++) {
        const item = INITIAL_DEFAULT_IMAGES[i];
        const docRef = adminDb.collection('groupRideDefaultImages').doc(`default_img_${i + 1}`);
        batch.set(docRef, {
          ...item,
          createdAt: FieldValue.serverTimestamp(),
        });
        images.push({ id: docRef.id, ...item });
      }
      await batch.commit().catch(() => {});
    }

    const activeImages = images.filter((img: any) => img.isActive !== false);

    return NextResponse.json({
      success: true,
      images: activeImages,
    });
  } catch (err: unknown) {
    console.error('Fetch group ride images error:', err);
    return NextResponse.json({ error: 'Failed to fetch default images' }, { status: 500 });
  }
}
