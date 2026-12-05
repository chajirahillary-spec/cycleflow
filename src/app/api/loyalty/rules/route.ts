import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { getLoyaltyConfig, invalidateLoyaltyConfigCache, LoyaltyRule, LoyaltyReward, LoyaltyPenaltyRule } from '@/lib/loyaltyEngine';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export async function GET(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_LOYALTY',
      orgAccessMode: 'READ',
    });
    if (errorResponse) return errorResponse;

    const { businessId } = authContext!;
    const config = await getLoyaltyConfig(businessId);

    return NextResponse.json({ success: true, ...config });
  } catch (error: any) {
    console.error('Fetch loyalty rules error:', error);
    return NextResponse.json({ error: error.message || 'Failed to load loyalty configuration' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 15, windowMs: 60000, keyPrefix: 'loyalty-rules-put' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_LOYALTY_RULES',
    });
    if (errorResponse) return errorResponse;

    const { businessId } = authContext!;
    const body = await req.json();
    const { rules, rewards, penalties, conversion } = body as {
      rules?: LoyaltyRule[];
      rewards?: LoyaltyReward[];
      penalties?: LoyaltyPenaltyRule[];
      conversion?: { kesPerPoint?: number; minPointsToRedeem?: number };
    };

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const batch = adminDb.batch();

    // Update rules if provided
    if (Array.isArray(rules)) {
      for (const r of rules) {
        if (!r.type) continue;
        const ref = adminDb.collection('businesses').doc(businessId).collection('loyaltyRules').doc(r.type);
        batch.set(ref, {
          id: r.type,
          businessId,
          type: r.type,
          name: r.name || r.type,
          points: Number(r.points) || 0,
          enabled: r.enabled !== false,
          description: r.description || '',
        }, { merge: true });
      }
    }

    // Update rewards if provided
    if (Array.isArray(rewards)) {
      for (const rw of rewards) {
        const rewardId = rw.id || adminDb.collection('businesses').doc(businessId).collection('loyaltyRewards').doc().id;
        const ref = adminDb.collection('businesses').doc(businessId).collection('loyaltyRewards').doc(rewardId);
        batch.set(ref, {
          id: rewardId,
          businessId,
          name: rw.name,
          pointsRequired: Number(rw.pointsRequired) || 50,
          rewardType: rw.rewardType || 'DISCOUNT',
          value: Number(rw.value) || 0,
          enabled: rw.enabled !== false,
          description: rw.description || '',
        }, { merge: true });
      }
    }

    // Update penalties if provided
    if (Array.isArray(penalties)) {
      for (const p of penalties) {
        if (!p.type) continue;
        const ref = adminDb.collection('businesses').doc(businessId).collection('loyaltyPenalties').doc(p.type);
        batch.set(ref, {
          id: p.type,
          businessId,
          type: p.type,
          name: p.name || p.type,
          points: Number(p.points) <= 0 ? Number(p.points) : -Number(p.points),
          enabled: p.enabled !== false,
          description: p.description || '',
        }, { merge: true });
      }
    }

    // Update conversion settings on organization document if provided
    if (conversion && typeof conversion === 'object') {
      const parsedRate = Number(conversion.kesPerPoint);
      const parsedMinPts = Number(conversion.minPointsToRedeem);
      if (Number.isFinite(parsedRate) && parsedRate > 0 && parsedRate <= 100) {
        const bizRef = adminDb.collection('businesses').doc(businessId);
        batch.set(
          bizRef,
          {
            settings: {
              loyalty: {
                kesPerPoint: Number(parsedRate.toFixed(6)),
                ...(Number.isFinite(parsedMinPts) && parsedMinPts >= 1
                  ? { minPointsToRedeem: Math.floor(parsedMinPts) }
                  : {}),
              },
            },
          },
          { merge: true }
        );
      }
    }

    await batch.commit();
    invalidateLoyaltyConfigCache(businessId);

    // Return freshly updated configuration
    const updatedConfig = await getLoyaltyConfig(businessId, true);
    return NextResponse.json({ success: true, message: 'Loyalty configuration saved successfully', ...updatedConfig });
  } catch (error: any) {
    console.error('Update loyalty rules error:', error);
    return NextResponse.json({ error: error.message || 'Failed to update loyalty configuration' }, { status: 500 });
  }
}
