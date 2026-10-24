import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    // Lookup business by slug or document id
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

    const data = bizDoc.data()!;

    // Check if business is active
    if (data.status === 'suspended') {
      return NextResponse.json({
        enabled: false,
        message: 'This organization is currently suspended.',
      });
    }

    // Check if Super Admin enabled customer portal
    const isPortalAllowed = Boolean(data.portalEnabled || data.settings?.portal?.enabled);

    if (!isPortalAllowed) {
      return NextResponse.json({
        enabled: false,
        message: 'Public online reservations are not enabled for this organization. Please visit the station in person.',
        businessName: data.name,
      });
    }

    const branding = data.settings?.branding || {};
    const portal = data.settings?.portal || {};
    const pricing = data.settings?.pricing || {};

    // Calculate station open/closed status in Kenya Time (EAT UTC+3)
    const nowKenya = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Nairobi' }));
    const currentHour = nowKenya.getHours();
    const currentMinute = nowKenya.getMinutes();
    const currentTimeVal = currentHour * 60 + currentMinute;

    const startStr = portal.operatingHoursStart || '07:00';
    const endStr = portal.operatingHoursEnd || '20:00';

    const [sH, sM] = startStr.split(':').map(Number);
    const [eH, eM] = endStr.split(':').map(Number);
    const startTimeVal = (sH || 7) * 60 + (sM || 0);
    const endTimeVal = (eH || 20) * 60 + (eM || 0);

    const isOpen = currentTimeVal >= startTimeVal && currentTimeVal <= endTimeVal;

    return NextResponse.json({
      enabled: true,
      businessId: bizDoc.id,
      name: data.name,
      slug: data.slug || bizDoc.id,
      logoUrl: branding.logoUrl || data.logoUrl || null,
      phone: data.phone || '',
      location: data.location || 'Main Station',
      currency: data.currency || 'KES',
      isOpen,
      operatingHours: {
        start: startStr,
        end: endStr,
      },
      branding: {
        primaryColor: branding.primaryColor || '#087F5B',
        secondaryColor: branding.secondaryColor || '#174A3A',
        accentColor: branding.accentColor || '#0ea5e9',
        themePreset: branding.themePreset || 'emerald',
      },
      portal: {
        holdWindowMinutes: portal.holdWindowMinutes || 25,
        welcomeBanner: portal.welcomeBanner || `Welcome to ${data.name}! Reserve bikes live.`,
        stationAddress: portal.stationAddress || data.location || 'Main Station',
        requireReturnPhoto: portal.requireReturnPhoto ?? false,
        allowSelfUnlock: portal.allowSelfUnlock ?? true,
      },
      pricing: {
        hourlyRate: pricing.hourlyRate || 50,
        dailyRate: pricing.dailyRate || 300,
        billingModel: pricing.billingModel || 'exact',
      },
    });
  } catch (error: any) {
    console.error('Portal config error:', error);
    return NextResponse.json({ error: error.message || 'Internal error' }, { status: 500 });
  }
}
