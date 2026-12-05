import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { AggregateField, FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth, invalidateAuthCache } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { normalizeBusinessStatus, normalizeWalletEntitlement } from '@/lib/governancePure';
import { isBusinessAllowedByEnv, invalidateCallbackTokenCache } from '@/lib/mpesa/config';
import { isSafeDocId } from '@/lib/customers/searchPure';
import { hasCompleteTenantMpesaCredentials, type TenantMpesaStoredDoc } from '@/lib/mpesa/tenantConfigPure';
import { checkMemberPermission } from '@/lib/permissions';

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
    const rl = rateLimit(req, { limit: 10, windowMs: 3600_000, keyPrefix: 'register-business' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, { skipBusinessCheck: true });
    if (errorResponse) return errorResponse;

    const { uid, email } = authContext!;
    const body = await req.json();
    const { name, slug: rawSlug, codePrefix: rawPrefix, phone, location, currency, timezone, settings } = body;

    if (!name || String(name).trim().length < 2) {
      return NextResponse.json({ error: 'Missing or invalid organization name' }, { status: 400 });
    }

    const slug = (rawSlug || String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''))
      .trim()
      .toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/.test(slug)) {
      return NextResponse.json(
        { error: 'Organization slug must be 3–48 lowercase letters, numbers, or hyphens.' },
        { status: 400 }
      );
    }
    const codePrefix = (rawPrefix || String(name).replace(/[^a-zA-Z0-9]/g, '').slice(0, 2) || 'CF')
      .trim()
      .toUpperCase()
      .slice(0, 4);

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
      name: String(name).trim(),
      slug,
      codePrefix,
      phone: phone || '',
      email: email || '',
      location: location || 'Main Station',
      currency: currency || 'KES',
      timezone: timezone || 'Africa/Nairobi',
      status: 'PENDING_APPROVAL',
      subscriptionPlan: 'starter',
      portalEnabled: false,
      cmsApproved: false,
      mpesaEnabled: false,
      groupCheckoutEnabled: false,
      walletEnabled: false,
      walletEntitlement: {
        status: 'NOT_REQUESTED',
        lastUpdatedAt: new Date().toISOString(),
        lastUpdatedByUid: uid,
        lastUpdatedByEmail: email,
      },
      settings: {
        pricing: {
          hourlyRate: Number(settings?.pricing?.hourlyRate) || 60,
          dailyRate: Number(settings?.pricing?.dailyRate) || 300,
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
        portal: {
          enabled: false,
        },
        modules: {
          bikeRentals: true,
          websiteCms: false,
          mpesaStkPush: false,
          groupCheckout: false,
          digitalWallet: false,
        },
        notifications: {
          bookingNotifications: true,
          paymentNotifications: true,
          returnNotifications: true,
          maintenanceAlerts: true,
        },
      },
      registeredByUid: uid,
      registeredByEmail: email,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await adminDb!.runTransaction(async (transaction) => {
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
        businessName: String(name).trim(),
        role: 'owner',
        roles: ['owner'],
        permissionsVersion: 1,
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Initialize counter
      const counterRef = businessDocRef.collection('settings').doc('counters');
      transaction.set(counterRef, {
        bikes: 0,
        bookings: 1000,
        updatedAt: FieldValue.serverTimestamp(),
      });

      const histRef = businessDocRef.collection('governanceHistory').doc();
      transaction.set(histRef, {
        id: histRef.id,
        businessId,
        scope: 'ORGANIZATION',
        action: 'ORG_REGISTERED',
        previousState: null,
        newState: { status: 'PENDING_APPROVAL' },
        reason: 'New organization registered; awaiting Super-Admin review.',
        actorUid: uid,
        actorEmail: email,
        createdAt: FieldValue.serverTimestamp(),
      });

      const auditRef = adminDb!.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        businessId,
        action: 'ORG_REGISTERED',
        performedByUid: uid,
        performedByEmail: email,
        entityId: businessId,
        details: { name: String(name).trim(), slug, status: 'PENDING_APPROVAL' },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    invalidateAuthCache(uid);
    return NextResponse.json({
      success: true,
      businessId,
      business: newBusiness,
      pendingApproval: true,
    });
  } catch (error: any) {
    console.error('Create organization error:', error);
    return NextResponse.json({ error: error.message || 'Failed to create organization' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      orgAccessMode: 'ONBOARDING_PROFILE',
    });
    if (errorResponse) return errorResponse;

    const { businessId, isPlatformAdmin, uid, email: actorEmail, role, roles, customPermissions, useCustomPermissions, orgRoleOverrides } = authContext!;
    const body = await req.json();
    const targetBusinessId = (isPlatformAdmin && body.businessId) ? String(body.businessId).trim() : businessId;
    if (!isSafeDocId(targetBusinessId)) {
      return NextResponse.json({ error: 'Invalid business identifier.' }, { status: 400 });
    }

    const hasSettingsPerm =
      isPlatformAdmin ||
      checkMemberPermission({ role, roles, customPermissions, useCustomPermissions }, 'MANAGE_BUSINESS_SETTINGS', orgRoleOverrides);
    const hasPricingPerm =
      isPlatformAdmin ||
      checkMemberPermission({ role, roles, customPermissions, useCustomPermissions }, 'MANAGE_PRICING', orgRoleOverrides);

    if (!hasSettingsPerm && !(body.settings?.pricing && hasPricingPerm)) {
      return NextResponse.json(
        { error: 'Forbidden: Missing MANAGE_BUSINESS_SETTINGS or MANAGE_PRICING permission.' },
        { status: 403 }
      );
    }

    const { name, phone, email, location, currency, timezone, status, subscriptionPlan, settings, codePrefix, portalEnabled, cmsApproved, mpesaEnabled, groupCheckoutEnabled, walletEnabled, logoUrl } = body;

    const existingSnap = await adminDb!.collection('businesses').doc(targetBusinessId).get();
    if (!existingSnap.exists) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }
    const existingData = existingSnap.data()!;
    const prevNormalizedStatus = normalizeBusinessStatus(existingData.status);

    const updatePayload: Record<string, unknown> = {
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (hasSettingsPerm) {
      if (name) updatePayload.name = name;
      if (phone !== undefined) updatePayload.phone = phone;
      if (email !== undefined) updatePayload.email = email;
      if (location !== undefined) updatePayload.location = location;
      if (currency !== undefined) updatePayload.currency = currency;
      if (timezone !== undefined) updatePayload.timezone = timezone;
      if (codePrefix !== undefined) updatePayload.codePrefix = String(codePrefix).toUpperCase().slice(0, 4);
      if (logoUrl !== undefined) updatePayload.logoUrl = logoUrl;
    }

    if (isPlatformAdmin) {
      if (status !== undefined) {
        updatePayload.status = normalizeBusinessStatus(status);
      }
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
        const nextMpesaBool = Boolean(mpesaEnabled);
        const gwRef = adminDb!.collection('paymentGatewayConfigs').doc(targetBusinessId);
        const gwSnap = await gwRef.get();
        const gwMpesa = gwSnap.exists
          ? ((gwSnap.data()?.mpesa as TenantMpesaStoredDoc) || null)
          : null;
        const hasTenantCreds = hasCompleteTenantMpesaCredentials(gwMpesa);
        const envCovered = isBusinessAllowedByEnv(
          targetBusinessId,
          String(existingData.slug || targetBusinessId)
        );

        if (nextMpesaBool && !hasTenantCreds && !envCovered) {
          return NextResponse.json(
            {
              error:
                'Daraja API credentials have not been configured for this organization yet. Paste and save its Consumer Key, Consumer Secret, Passkey, and Shortcode/Till first.',
              code: 'MPESA_CREDENTIALS_REQUIRED',
            },
            { status: 409 }
          );
        }

        updatePayload.mpesaEnabled = nextMpesaBool;
        updatePayload['settings.modules.mpesaStkPush'] = nextMpesaBool;
      }
      if (groupCheckoutEnabled !== undefined) {
        updatePayload.groupCheckoutEnabled = Boolean(groupCheckoutEnabled);
        updatePayload['settings.modules.groupCheckout'] = Boolean(groupCheckoutEnabled);
      }
      if (walletEnabled !== undefined) {
        if (Boolean(walletEnabled) && prevNormalizedStatus !== 'APPROVED' && normalizeBusinessStatus(updatePayload.status ?? existingData.status) !== 'APPROVED') {
          return NextResponse.json(
            { error: 'Cannot enable Digital Wallet for an unapproved or suspended organization.' },
            { status: 409 }
          );
        }
        const prevEnt = normalizeWalletEntitlement(existingData as Record<string, unknown>);
        const nextBool = Boolean(walletEnabled);
        const nowIso = new Date().toISOString();
        updatePayload.walletEnabled = nextBool;
        updatePayload['settings.modules.digitalWallet'] = nextBool;
        updatePayload.walletEntitlement = {
          ...prevEnt,
          status: nextBool ? 'APPROVED' : 'DISABLED',
          ...(nextBool
            ? {
                approvedAt: prevEnt.approvedAt || nowIso,
                approvedByUid: prevEnt.approvedByUid || uid,
                approvedByEmail: prevEnt.approvedByEmail || actorEmail,
                enabledAt: nowIso,
              }
            : { disabledAt: nowIso }),
          lastUpdatedAt: nowIso,
          lastUpdatedByUid: uid,
          lastUpdatedByEmail: actorEmail,
        };
      }
    }

    if (settings) {
      if (settings.pricing) {
        if (!hasPricingPerm) {
          return NextResponse.json(
            { error: 'Forbidden: Missing MANAGE_PRICING permission to modify rental rates.' },
            { status: 403 }
          );
        }
        updatePayload['settings.pricing'] = settings.pricing;
      }

      if (hasSettingsPerm) {
        if (settings.groupCheckout && typeof settings.groupCheckout === 'object') {
          const clamp = (v: unknown, lo: number, hi: number, fallback: number) => {
            const n = Math.floor(Number(v));
            return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
          };
          updatePayload['settings.groupCheckout'] = {
            maxBikes: clamp(settings.groupCheckout.maxBikes, 2, 30, 10),
            minCollateralItems: clamp(settings.groupCheckout.minCollateralItems, 1, 5, 1),
          };
        }
        if (settings.rental) updatePayload['settings.rental'] = settings.rental;
        if (settings.branding) {
          const brandingUpdate = { ...settings.branding };
          if (logoUrl !== undefined && !brandingUpdate.logoUrl) {
            brandingUpdate.logoUrl = logoUrl;
          }
          updatePayload['settings.branding'] = brandingUpdate;
        } else if (logoUrl !== undefined) {
          updatePayload['settings.branding.logoUrl'] = logoUrl;
        }
        if (settings.notifications) updatePayload['settings.notifications'] = settings.notifications;
        // CRITICAL SECURITY FIX (S3): Owners cannot overwrite settings.portal.enabled — preserve server portalEnabled
        if (settings.portal && typeof settings.portal === 'object') {
          const effectivePortalEnabled = isPlatformAdmin && portalEnabled !== undefined
            ? Boolean(portalEnabled)
            : Boolean(existingData.portalEnabled);
          updatePayload['settings.portal'] = {
            ...settings.portal,
            enabled: effectivePortalEnabled,
          };
        }
        if (settings.branding?.logoUrl) {
          updatePayload.logoUrl = settings.branding.logoUrl;
        }
      }
    }

    const batch = adminDb!.batch();
    let gwUpdated = false;
    if (isPlatformAdmin && mpesaEnabled !== undefined) {
      const nextMpesaBool = Boolean(mpesaEnabled);
      const gwRef = adminDb!.collection('paymentGatewayConfigs').doc(targetBusinessId);
      const gwSnap = await gwRef.get();
      if (gwSnap.exists) {
        const gwMpesa = (gwSnap.data()?.mpesa as TenantMpesaStoredDoc) || null;
        batch.set(
          gwRef,
          {
            mpesa: {
              ...(gwMpesa || {}),
              enabled: nextMpesaBool,
              updatedAt: FieldValue.serverTimestamp(),
              updatedByUid: uid,
              updatedByEmail: actorEmail,
            },
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        gwUpdated = true;
      }
    }
    batch.update(adminDb!.collection('businesses').doc(targetBusinessId), updatePayload);
    await batch.commit();
    if (gwUpdated) {
      invalidateCallbackTokenCache();
    }
    invalidateAuthCache();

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

    // Protect prepaid financial liability & immutable wallet ledger records from destructive deletion
    const [walletLedgersSnap, positiveWalletsSnap] = await Promise.all([
      businessRef.collection('walletLedger').limit(1).get(),
      businessRef.collection('wallets').where('availableBalanceMinor', '>', 0).limit(1).get(),
    ]);
    if (!walletLedgersSnap.empty || !positiveWalletsSnap.empty) {
      return NextResponse.json(
        {
          error:
            'Forbidden: Cannot delete an organization with wallet ledger history or outstanding prepaid customer credit. Suspend the organization and complete offboarding settlement first.',
        },
        { status: 409 }
      );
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
