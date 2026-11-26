import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminStorage } from '@/lib/firebase/admin';
import { AggregateField, FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';

export async function GET(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, { skipBusinessCheck: true });
    if (errorResponse) return errorResponse;

    const { isPlatformAdmin, uid } = authContext!;

    if (isPlatformAdmin) {
      // Platform admin gets comprehensive stats for all businesses
      const businessesSnap = await adminDb!.collection('businesses').get();
      
      const businesses = await Promise.all(
        businessesSnap.docs.map(async (doc) => {
          const bData = doc.data();
          const bId = doc.id;

          const completedBookingsQuery = adminDb!
            .collection('bookings')
            .where('businessId', '==', bId)
            .where('bookingStatus', '==', 'COMPLETED');

          const getTotalRevenue = async (): Promise<number> => {
            try {
              const aggSnap = await completedBookingsQuery
                .aggregate({ totalRevenue: AggregateField.sum('totalFare') })
                .get();
              return Number(aggSnap.data().totalRevenue) || 0;
            } catch {
              const snap = await completedBookingsQuery.select('totalFare').get();
              return snap.docs.reduce(
                (sum, bDoc) => sum + (Number(bDoc.data().totalFare) || 0),
                0
              );
            }
          };

          // Aggregated counts and revenue sum in parallel for Super-Admin overview
          const [bikesCountSnap, activeBookingsCountSnap, customersCountSnap, totalRevenue] = await Promise.all([
            adminDb!.collection('bikes').where('businessId', '==', bId).count().get(),
            adminDb!.collection('bookings').where('businessId', '==', bId).where('bookingStatus', '==', 'ACTIVE').count().get(),
            adminDb!.collection('customers').where('businessId', '==', bId).count().get(),
            getTotalRevenue(),
          ]);

          return {
            id: bId,
            ...bData,
            bikeCount: bikesCountSnap.data().count,
            activeBookingCount: activeBookingsCountSnap.data().count,
            customerCount: customersCountSnap.data().count,
            totalRevenue,
          };
        })
      );

      return NextResponse.json({ success: true, businesses });
    }

    // Normal user: list only businesses they are active members of
    const membershipsSnap = await adminDb!
      .collection('businessMembers')
      .where('userId', '==', uid)
      .where('status', '==', 'active')
      .get();

    const businessIds = membershipsSnap.docs.map((d) => d.data().businessId).filter(Boolean);
    if (businessIds.length === 0) {
      return NextResponse.json({ success: true, businesses: [] });
    }

    const businessRefs = businessIds.map((bId) => adminDb!.collection('businesses').doc(bId));
    const businessSnaps = await adminDb!.getAll(...businessRefs);
    const businesses = businessSnaps
      .filter((bSnap) => bSnap.exists)
      .map((bSnap) => ({ id: bSnap.id, ...bSnap.data() }));

    return NextResponse.json({ success: true, businesses });
  } catch (error: any) {
    console.error('Get businesses error:', error);
    return NextResponse.json({ error: error.message || 'Failed to fetch businesses' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, { skipBusinessCheck: true });
    if (errorResponse) return errorResponse;

    const { uid, email } = authContext!;
    const body = await req.json();
    const { name, slug: rawSlug, codePrefix: rawPrefix, phone, location, currency, timezone, settings } = body;

    if (!name) {
      return NextResponse.json({ error: 'Missing organization name' }, { status: 400 });
    }

    const slug = (rawSlug || name.toLowerCase().replace(/[^a-z0-9]/g, '-'))
      .trim()
      .toLowerCase();
    const codePrefix = (rawPrefix || name.slice(0, 2))
      .trim()
      .toUpperCase();

    const businessId = slug;

    // Check if business ID is already taken
    const existingSnap = await adminDb!.collection('businesses').doc(businessId).get();
    if (existingSnap.exists) {
      return NextResponse.json(
        { error: `Organization with slug '${slug}' already exists. Please choose a different name or slug.` },
        { status: 409 }
      );
    }

    const newBusiness = {
      id: businessId,
      name: name.trim(),
      slug,
      codePrefix,
      phone: phone || '',
      email: email || '',
      location: location || 'Main Station',
      currency: currency || 'KES',
      timezone: timezone || 'Africa/Nairobi',
      status: 'active',
      subscriptionPlan: 'starter',
      mpesaEnabled: false,
      groupCheckoutEnabled: false,
      settings: {
        pricing: {
          hourlyRate: settings?.pricing?.hourlyRate || 60,
          dailyRate: settings?.pricing?.dailyRate || 300,
          billingModel: settings?.pricing?.billingModel || 'exact',
          billingIntervalMinutes: 1,
          minimumRentalMinutes: 1,
        },
        rental: {
          requirePaymentBeforeRental: false,
          allowOvernightRentals: true,
          lateReturnEnabled: true,
          defaultLocation: location || 'Main Station',
          defaultCondition: 'Excellent',
        },
        branding: {
          primaryColor: '#087F5B',
          secondaryColor: '#174A3A',
        },
        notifications: {
          bookingNotifications: true,
          paymentNotifications: true,
          returnNotifications: true,
          maintenanceAlerts: true,
        },
      },
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await adminDb!.runTransaction(async (transaction) => {
      // Create business doc
      const businessDocRef = adminDb!.collection('businesses').doc(businessId);
      transaction.set(businessDocRef, newBusiness);

      // Create owner membership
      const memberId = `${uid}_${businessId}`;
      const memberRef = adminDb!.collection('businessMembers').doc(memberId);
      transaction.set(memberRef, {
        id: memberId,
        userId: uid,
        userEmail: email,
        userName: email.split('@')[0],
        businessId,
        businessName: name,
        role: 'owner',
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Initialize counter
      const counterRef = adminDb!.collection('businesses').doc(businessId).collection('settings').doc('counters');
      transaction.set(counterRef, {
        bikes: 0,
        bookings: 1000,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({ success: true, businessId, business: newBusiness });
  } catch (error: any) {
    console.error('Create organization error:', error);
    return NextResponse.json({ error: error.message || 'Failed to create organization' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredRole: 'owner',
    });
    if (errorResponse) return errorResponse;

    const { businessId, isPlatformAdmin } = authContext!;
    const body = await req.json();
    const targetBusinessId = (isPlatformAdmin && body.businessId) ? body.businessId : businessId;

    const { name, phone, email, location, currency, timezone, status, subscriptionPlan, settings, codePrefix, portalEnabled, cmsApproved, mpesaEnabled, groupCheckoutEnabled, logoUrl } = body;

    const updatePayload: Record<string, any> = {
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (name) updatePayload.name = name;
    if (phone !== undefined) updatePayload.phone = phone;
    if (email !== undefined) updatePayload.email = email;
    if (location !== undefined) updatePayload.location = location;
    if (currency !== undefined) updatePayload.currency = currency;
    if (timezone !== undefined) updatePayload.timezone = timezone;
    if (codePrefix !== undefined) updatePayload.codePrefix = codePrefix.toUpperCase();
    if (logoUrl !== undefined) {
      updatePayload.logoUrl = logoUrl;
      // Note: settings.branding.logoUrl is set via the settings.branding block below
      // to avoid Firestore duplicate field error when both are present simultaneously
    }

    if (isPlatformAdmin) {
      if (status !== undefined) updatePayload.status = status;
      if (subscriptionPlan !== undefined) updatePayload.subscriptionPlan = subscriptionPlan;
      if (portalEnabled !== undefined) {
        updatePayload.portalEnabled = Boolean(portalEnabled);
        updatePayload['settings.portal.enabled'] = Boolean(portalEnabled);
      }
      if (cmsApproved !== undefined) {
        updatePayload.cmsApproved = Boolean(cmsApproved);
        updatePayload['settings.modules.websiteCms'] = Boolean(cmsApproved);
      }
      if (mpesaEnabled !== undefined) {
        updatePayload.mpesaEnabled = Boolean(mpesaEnabled);
        updatePayload['settings.modules.mpesaStkPush'] = Boolean(mpesaEnabled);
      }
      if (groupCheckoutEnabled !== undefined) {
        updatePayload.groupCheckoutEnabled = Boolean(groupCheckoutEnabled);
        updatePayload['settings.modules.groupCheckout'] = Boolean(groupCheckoutEnabled);
      }
    }

    if (settings) {
      // Owner-tunable Group Check-Out limits (the feature itself is switched on/off by the Super-Admin only)
      if (settings.groupCheckout && typeof settings.groupCheckout === 'object') {
        const clamp = (v: any, lo: number, hi: number, fallback: number) => {
          const n = Math.floor(Number(v));
          return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
        };
        updatePayload['settings.groupCheckout'] = {
          maxBikes: clamp(settings.groupCheckout.maxBikes, 2, 30, 10),
          minCollateralItems: clamp(settings.groupCheckout.minCollateralItems, 1, 5, 1),
        };
      }
      if (settings.pricing) updatePayload['settings.pricing'] = settings.pricing;
      if (settings.rental) updatePayload['settings.rental'] = settings.rental;
      if (settings.branding) {
        // Include logoUrl in the branding block if it was also passed at top level
        const brandingUpdate = { ...settings.branding };
        if (logoUrl !== undefined && !brandingUpdate.logoUrl) {
          brandingUpdate.logoUrl = logoUrl;
        }
        updatePayload['settings.branding'] = brandingUpdate;
      } else if (logoUrl !== undefined) {
        // No full branding object — safe to use dotted path for just the logo
        updatePayload['settings.branding.logoUrl'] = logoUrl;
      }
      if (settings.notifications) updatePayload['settings.notifications'] = settings.notifications;
      if (settings.portal) updatePayload['settings.portal'] = settings.portal;
      if (settings.branding?.logoUrl) {
        updatePayload.logoUrl = settings.branding.logoUrl;
      }
    }

    await adminDb!.collection('businesses').doc(targetBusinessId).update(updatePayload);

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Update business error:', error);
    return NextResponse.json({ error: error.message || 'Failed to update business' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      allowPlatformAdminOnly: true,
    });
    if (errorResponse) return errorResponse;

    const url = new URL(req.url);
    const targetBusinessId = url.searchParams.get('businessId') || url.searchParams.get('id');

    if (!targetBusinessId) {
      return NextResponse.json({ error: 'Bad Request: Missing business ID' }, { status: 400 });
    }

    if (targetBusinessId === 'swift-pedals') {
      return NextResponse.json({ error: 'Forbidden: The flagship organization Swift Pedals cannot be deleted.' }, { status: 403 });
    }

    const businessRef = adminDb!.collection('businesses').doc(targetBusinessId);
    const busSnap = await businessRef.get();
    if (!busSnap.exists) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    // Helper to delete all documents in a collection matching businessId in chunks of 400
    const deleteByBusinessId = async (collectionName: string) => {
      const snap = await adminDb!
        .collection(collectionName)
        .where('businessId', '==', targetBusinessId)
        .select()
        .get();
      if (snap.empty) return;
      const CHUNK_SIZE = 400;
      for (let i = 0; i < snap.docs.length; i += CHUNK_SIZE) {
        const chunk = snap.docs.slice(i, i + CHUNK_SIZE);
        const batch = adminDb!.batch();
        chunk.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    };

    await Promise.all([
      deleteByBusinessId('bikes'),
      deleteByBusinessId('bookings'),
      deleteByBusinessId('customers'),
      deleteByBusinessId('maintenance'),
      deleteByBusinessId('notifications'),
      deleteByBusinessId('payments'),
      deleteByBusinessId('mpesaTransactions'),
      deleteByBusinessId('businessMembers'),
      adminDb!.collection('paymentGatewayConfigs').doc(targetBusinessId).delete().catch(() => {}),
    ]);

    await businessRef.delete();

    return NextResponse.json({ success: true, message: `Organization '${targetBusinessId}' and all its data deleted successfully.` });
  } catch (error: any) {
    console.error('Delete organization error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete organization' }, { status: 500 });
  }
}
