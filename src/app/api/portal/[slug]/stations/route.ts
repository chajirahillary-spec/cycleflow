import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';

type RouteContext = { params: Promise<{ slug: string }> };

export interface StationDoc {
  id: string;
  businessId: string;
  name: string;
  description: string;
  address: string;
  latitude: number;
  longitude: number;
  phone: string;
  openingHours: string;
  isActive: boolean;
  isMain?: boolean;
}

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    // Resolve business
    let bizDoc = await adminDb.collection('businesses').doc(slug).get();
    if (!bizDoc.exists) {
      const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
      if (!snap.empty) {
        bizDoc = snap.docs[0];
      }
    }

    if (!bizDoc.exists) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const businessId = bizDoc.id;
    const bizData = bizDoc.data()!;

    // Query stations: subcollection businesses/{businessId}/stations
    let stationsSnap = await adminDb
      .collection('businesses')
      .doc(businessId)
      .collection('stations')
      .get();

    let stations: StationDoc[] = stationsSnap.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    } as StationDoc));

    // If empty in subcollection, check root 'stations' collection with businessId filter
    if (stations.length === 0) {
      const rootSnap = await adminDb
        .collection('stations')
        .where('businessId', '==', businessId)
        .get();
      stations = rootSnap.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      } as StationDoc));
    }

    // If still empty, seed default main station into Firestore from business configuration (Section 16 & 91)
    if (stations.length === 0) {
      const defaultStationRef = adminDb
        .collection('businesses')
        .doc(businessId)
        .collection('stations')
        .doc('main_station');

      const defaultStation: Omit<StationDoc, 'id'> = {
        businessId,
        name: `${bizData.name || 'Cycleflow'} Main Station`,
        description: 'Primary bicycle pickup, return terminal, and customer service hub.',
        address: bizData.settings?.portal?.stationAddress || bizData.location || 'Main Campus Gate',
        latitude: -0.3698,
        longitude: 35.9323,
        phone: bizData.phone || '+254700000000',
        openingHours: `${bizData.settings?.portal?.operatingHoursStart || '07:00'} - ${bizData.settings?.portal?.operatingHoursEnd || '20:00'}`,
        isActive: true,
        isMain: true,
      };

      await defaultStationRef.set({
        ...defaultStation,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Update business mainStationId
      await bizDoc.ref.update({
        mainStationId: defaultStationRef.id,
      }).catch(() => {});

      stations.push({
        id: defaultStationRef.id,
        ...defaultStation,
      });
    }

    // Filter active stations
    const activeStations = stations.filter((s) => s.isActive !== false);

    // Resolve mainStation (Section 91)
    const mainStationId = bizData.mainStationId;
    let mainStation = activeStations.find((s) => s.id === mainStationId || s.isMain) || activeStations[0] || null;

    return NextResponse.json({
      success: true,
      stations: activeStations,
      mainStation,
      hasMainStationConfigured: Boolean(mainStation),
    });
  } catch (err: unknown) {
    console.error('Stations GET error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch stations' },
      { status: 500 }
    );
  }
}
