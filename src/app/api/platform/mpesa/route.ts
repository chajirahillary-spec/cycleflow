import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { requireRecentAuth, verifyApiAuth } from '@/lib/firebase/authServer';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { getAccessToken, DarajaError } from '@/lib/mpesa/daraja';
import {
  getDefaultCallbackBaseUrl,
  getTenantGatewaySummary,
  invalidateCallbackTokenCache,
  type MpesaConfig,
} from '@/lib/mpesa/config';
import {
  decryptTenantMpesaField,
  encryptTenantMpesaField,
  getVaultRuntimeStatus,
  hashCallbackToken,
  isEncryptedVaultValue,
} from '@/lib/mpesa/secretVault';
import {
  FORBIDDEN_CALLBACK_KEYWORDS,
  mapTestStatusToMessage,
  sanitizeDarajaTestStatus,
  validateAndNormalizeTenantMpesaInput,
  type MpesaTestStatusCode,
  type TenantMpesaStoredDoc,
} from '@/lib/mpesa/tenantConfigPure';
import { isSafeDocId } from '@/lib/customers/searchPure';

function resolveRequestCallbackBaseUrl(req: NextRequest): string {
  const envExplicit = (process.env.MPESA_CALLBACK_BASE_URL || '').trim().replace(/\/+$/, '');
  if (envExplicit) return envExplicit;
  const siteEnv = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  if (siteEnv.startsWith('https://') && !siteEnv.includes('localhost') && !siteEnv.includes('127.0.0.1')) {
    return siteEnv;
  }
  const fwdHost = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').split(',')[0].trim();
  const fwdProto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const originCandidate =
    fwdHost && (fwdProto === 'https' || req.nextUrl.protocol === 'https:')
      ? `https://${fwdHost}`
      : req.nextUrl.origin;
  const lower = originCandidate.toLowerCase();
  if (
    lower.startsWith('https://') &&
    !lower.includes('localhost') &&
    !lower.includes('127.0.0.1') &&
    !FORBIDDEN_CALLBACK_KEYWORDS.some((kw) => lower.includes(kw))
  ) {
    return originCandidate.replace(/\/+$/, '');
  }
  return getDefaultCallbackBaseUrl();
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MPESA_AUDIT_ACTIONS = new Set([
  'MPESA_CREDENTIALS_ADDED',
  'MPESA_CREDENTIALS_REPLACED',
  'MPESA_GATEWAY_ENABLED',
  'MPESA_GATEWAY_DISABLED',
  'MPESA_ENVIRONMENT_CHANGED',
  'MPESA_CONNECTION_TESTED',
  'MPESA_CALLBACK_TOKEN_ROTATED',
  'MPESA_GATEWAY_CONFIG_UPDATED',
]);

function canManageOrgGateway(authContext: NonNullable<Awaited<ReturnType<typeof verifyApiAuth>>['authContext']>): boolean {
  if (authContext.isPlatformAdmin) return true;
  if (authContext.role === 'owner' || authContext.roles?.includes('owner')) return true;
  return (
    hasAuthPermission(authContext, 'MANAGE_PAYMENT_GATEWAY') ||
    hasAuthPermission(authContext, 'MANAGE_BUSINESS_SETTINGS')
  );
}

function decryptStoredMpesaForValidation(
  businessId: string,
  docData: TenantMpesaStoredDoc | null
): { plain: TenantMpesaStoredDoc | null; hadDecryptionFailure: boolean } {
  if (!docData) return { plain: null, hadDecryptionFailure: false };
  let hadDecryptionFailure = false;
  const safeDecrypt = (field: 'consumerKey' | 'consumerSecret' | 'passkey' | 'callbackToken', raw: unknown): string => {
    if (typeof raw !== 'string' || !raw.trim()) return '';
    try {
      return decryptTenantMpesaField(businessId, field, raw);
    } catch {
      hadDecryptionFailure = true;
      return '';
    }
  };
  return {
    hadDecryptionFailure,
    plain: {
      ...docData,
      consumerKey: safeDecrypt('consumerKey', docData.consumerKey),
      consumerSecret: safeDecrypt('consumerSecret', docData.consumerSecret),
      passkey: safeDecrypt('passkey', docData.passkey),
      callbackToken: safeDecrypt('callbackToken', docData.callbackToken),
    },
  };
}

function classifyDarajaTestFailure(err: unknown): MpesaTestStatusCode {
  if (err instanceof DarajaError) {
    if (err.httpStatus === 401 || err.httpStatus === 403 || err.code === '401.002.01') {
      return 'authentication_failed';
    }
    if (err.httpStatus === 400) {
      return 'invalid_configuration';
    }
    return 'service_unavailable';
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  if (msg.includes('incomplete') || msg.includes('missing')) {
    return 'configuration_incomplete';
  }
  if (msg.includes('shortcode') || msg.includes('sandbox') || msg.includes('callback')) {
    return 'invalid_configuration';
  }
  return 'service_unavailable';
}

function buildEncryptedMpesaPersistence(params: {
  businessId: string;
  config: {
    enabled: boolean;
    environment: 'sandbox' | 'production';
    transactionType: 'CustomerBuyGoodsOnline' | 'CustomerPayBillOnline';
    consumerKey: string;
    consumerSecret: string;
    passkey: string;
    shortCode: string;
    partyB: string;
    accountReference: string | null;
    callbackBaseUrl: string;
    callbackToken: string;
  };
  uid: string;
  email: string;
}) {
  const { businessId, config, uid, email } = params;
  return {
    enabled: config.enabled,
    environment: config.environment,
    transactionType: config.transactionType,
    consumerKey: encryptTenantMpesaField(businessId, 'consumerKey', config.consumerKey),
    consumerSecret: encryptTenantMpesaField(businessId, 'consumerSecret', config.consumerSecret),
    passkey: encryptTenantMpesaField(businessId, 'passkey', config.passkey),
    shortCode: config.shortCode,
    partyB: config.partyB,
    accountReference: config.accountReference,
    callbackBaseUrl: config.callbackBaseUrl,
    callbackToken: encryptTenantMpesaField(businessId, 'callbackToken', config.callbackToken),
    callbackTokenHash: hashCallbackToken(config.callbackToken),
    // Explicitly remove any legacy plaintext callbackUrl (which embedded the secret token)
    callbackUrl: FieldValue.delete(),
    encryptionVersion: 'v1',
    updatedAt: FieldValue.serverTimestamp(),
    updatedByUid: uid,
    updatedByEmail: email || 'authorized-admin',
  };
}

/**
 * GET /api/platform/mpesa
 * Returns strictly non-secret M-Pesa gateway readiness metadata.
 * - Super-Admin may list all organizations or query a specific `?businessId=...`
 * - Organization admin with `MANAGE_PAYMENT_GATEWAY` (or `MANAGE_BUSINESS_SETTINGS`)
 *   may inspect ONLY their own `?businessId=...`.
 * - Zero API keys, zero partial/masked credentials, and zero webhook secret tokens are returned.
 */
export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'platform-mpesa-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const requestedBizId = (req.nextUrl.searchParams.get('businessId') || '').trim();
  const includeAudit = req.nextUrl.searchParams.get('includeAudit') === '1';

  const { authContext, errorResponse } = await verifyApiAuth(
    req,
    requestedBizId
      ? { allowPlatformAdminOnly: false }
      : { allowPlatformAdminOnly: true, skipBusinessCheck: true }
  );
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { isPlatformAdmin, businessId: callerBusinessId } = authContext!;

  if (requestedBizId) {
    if (!isSafeDocId(requestedBizId)) {
      return NextResponse.json({ error: 'Invalid businessId' }, { status: 400 });
    }
    if (!isPlatformAdmin && requestedBizId !== callerBusinessId) {
      return NextResponse.json(
        { error: 'Forbidden: Cross-organization gateway access denied.' },
        { status: 403 }
      );
    }
    if (!canManageOrgGateway(authContext!)) {
      return NextResponse.json(
        { error: 'Forbidden: Missing MANAGE_PAYMENT_GATEWAY permission.' },
        { status: 403 }
      );
    }

    const [bizSnap, gwSingleSnap] = await Promise.all([
      adminDb.collection('businesses').doc(requestedBizId).get(),
      adminDb.collection('paymentGatewayConfigs').doc(requestedBizId).get(),
    ]);
    if (!bizSnap.exists) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }
    const b = bizSnap.data()!;
    const tenantMpesaRaw = gwSingleSnap.exists
      ? ((gwSingleSnap.data()?.mpesa as TenantMpesaStoredDoc) || null)
      : null;
    const summary = await getTenantGatewaySummary({
      businessId: bizSnap.id,
      slug: String(b.slug || bizSnap.id),
      bizMpesaEnabled: Boolean(b.mpesaEnabled || b.settings?.modules?.mpesaStkPush),
      tenantDocData: tenantMpesaRaw,
    });
    const vaultStatus = getVaultRuntimeStatus();
    const decryptCheck = decryptStoredMpesaForValidation(bizSnap.id, tenantMpesaRaw);
    const vaultHealth = {
      vaultMode: vaultStatus.mode,
      canDecryptStoredSecrets: !decryptCheck.hadDecryptionFailure,
      issueMessage:
        vaultStatus.mode === 'unconfigured'
          ? 'M-Pesa Vault key is not configured on this server (set MPESA_VAULT_MASTER_KEY or FIREBASE_PRIVATE_KEY in App Hosting Secret Manager & apphosting.yaml).'
          : decryptCheck.hadDecryptionFailure
            ? 'Stored M-Pesa credentials could not be decrypted with this server vault key. Mount the matching MPESA_VAULT_MASTER_KEY / FIREBASE_PRIVATE_KEY secret, or re-enter and save credentials here.'
            : null,
    };

    let auditTrail: Array<{
      id: string;
      action: string;
      performedByEmail: string | null;
      createdAt: string | null;
      summary: string;
    }> = [];

    if (includeAudit) {
      try {
        const auditSnap = await adminDb
          .collection('auditLogs')
          .where('businessId', '==', requestedBizId)
          .limit(60)
          .get();

        auditTrail = auditSnap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Record<string, unknown>))
          .filter((d) => MPESA_AUDIT_ACTIONS.has(String(d.action || '')))
          .map((d) => {
            const ts = d.createdAt || d.timestamp;
            const iso =
              ts && typeof (ts as { toDate?: () => Date }).toDate === 'function'
                ? (ts as { toDate: () => Date }).toDate().toISOString()
                : typeof ts === 'string'
                  ? ts
                  : null;
            const det = (d.details && typeof d.details === 'object'
              ? d.details
              : {}) as Record<string, unknown>;
            const action = String(d.action || 'MPESA_GATEWAY_CONFIG_UPDATED');
            let actionSummary = action.replace(/_/g, ' ');
            if (action === 'MPESA_CONNECTION_TESTED') {
              const sanitized = sanitizeDarajaTestStatus({
                ok: typeof det.ok === 'boolean' ? det.ok : null,
                statusCode: det.status,
              });
              actionSummary = `Connection test: ${sanitized.message || 'Completed'}`;
            } else if (action === 'MPESA_ENVIRONMENT_CHANGED') {
              actionSummary = `Environment changed (${String(det.from || '?')} → ${String(det.to || '?')})`;
            } else if (action === 'MPESA_CREDENTIALS_ADDED') {
              actionSummary = `M-Pesa credentials added (${String(det.environment || 'production')})`;
            } else if (action === 'MPESA_CREDENTIALS_REPLACED') {
              actionSummary = `Production/API credentials updated`;
            } else if (action === 'MPESA_GATEWAY_ENABLED') {
              actionSummary = `M-Pesa gateway enabled`;
            } else if (action === 'MPESA_GATEWAY_DISABLED') {
              actionSummary = `M-Pesa gateway disabled`;
            } else if (action === 'MPESA_CALLBACK_TOKEN_ROTATED') {
              actionSummary = `Webhook verification token rotated`;
            }
            return {
              id: String(d.id),
              action,
              performedByEmail: d.performedByEmail ? String(d.performedByEmail) : null,
              createdAt: iso,
              summary: actionSummary,
            };
          })
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
          .slice(0, 12);
      } catch {
        auditTrail = [];
      }
    }

    return NextResponse.json({ success: true, gateway: summary, auditTrail, vaultHealth });
  }

  const [bizSnap, gwSnap] = await Promise.all([
    adminDb.collection('businesses').get(),
    adminDb.collection('paymentGatewayConfigs').get(),
  ]);

  const gwById = new Map<string, TenantMpesaStoredDoc | null>();
  for (const doc of gwSnap.docs) {
    gwById.set(doc.id, (doc.data()?.mpesa as TenantMpesaStoredDoc) || null);
  }

  const gateways: Record<string, Awaited<ReturnType<typeof getTenantGatewaySummary>>> = {};
  for (const bDoc of bizSnap.docs) {
    const b = bDoc.data();
    gateways[bDoc.id] = await getTenantGatewaySummary({
      businessId: bDoc.id,
      slug: String(b.slug || bDoc.id),
      bizMpesaEnabled: Boolean(b.mpesaEnabled || b.settings?.modules?.mpesaStkPush),
      tenantDocData: gwById.has(bDoc.id) ? gwById.get(bDoc.id)! : null,
    });
  }

  return NextResponse.json({ success: true, gateways });
}

/**
 * POST /api/platform/mpesa
 * Provisions, tests, toggles, or rotates per-organization Safaricom Daraja M-Pesa
 * credentials (`paymentGatewayConfigs/{businessId}`), encrypted with AES-256-GCM.
 *
 * Authorization:
 * - Platform Super-Admin (any organization) OR
 * - Organization Owner/Admin with `MANAGE_PAYMENT_GATEWAY` (strictly their own organization).
 * - Credential mutation (`save`, `rotate_callback_token`) enforces fresh `auth_time` (<= 15m).
 */
export async function POST(req: NextRequest) {
  const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'platform-mpesa-post' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
  }

  const action = String(body.action || 'save').trim();
  const businessId = typeof body.businessId === 'string' ? body.businessId.trim() : '';
  if (!isSafeDocId(businessId)) {
    return NextResponse.json({ error: 'Valid businessId is required.' }, { status: 400 });
  }

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredBusinessId: businessId,
    allowPlatformAdminOnly: false,
    bypassCache: true,
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { uid, email, isPlatformAdmin, businessId: callerBusinessId } = authContext!;
  if (!isPlatformAdmin && callerBusinessId !== businessId) {
    return NextResponse.json(
      { error: 'Forbidden: Cross-organization payment gateway updates are denied.' },
      { status: 403 }
    );
  }
  if (!canManageOrgGateway(authContext!)) {
    return NextResponse.json(
      { error: 'Forbidden: Missing MANAGE_PAYMENT_GATEWAY permission.' },
      { status: 403 }
    );
  }

  // Step-up authentication check on secret-mutating operations
  if (action === 'save' || action === 'rotate_callback_token') {
    const reauthError = requireRecentAuth(authContext!, 900);
    if (reauthError) return reauthError;
  }

  const bizRef = adminDb.collection('businesses').doc(businessId);
  const gwRef = adminDb.collection('paymentGatewayConfigs').doc(businessId);
  const [bizSnap, gwSnap] = await Promise.all([bizRef.get(), gwRef.get()]);

  if (!bizSnap.exists) {
    return NextResponse.json({ error: 'Organization not found.' }, { status: 404 });
  }
  const bizData = bizSnap.data()!;
  const existingMpesaRaw = gwSnap.exists
    ? ((gwSnap.data()?.mpesa as TenantMpesaStoredDoc) || null)
    : null;
  const { plain: existingMpesaPlain, hadDecryptionFailure } = decryptStoredMpesaForValidation(
    businessId,
    existingMpesaRaw
  );
  const vaultRuntime = getVaultRuntimeStatus();
  if ((action === 'save' || action === 'rotate_callback_token') && vaultRuntime.mode === 'unconfigured') {
    return NextResponse.json(
      {
        error:
          'M-Pesa vault master key is not configured on this server. Add MPESA_VAULT_MASTER_KEY (or FIREBASE_PRIVATE_KEY) in Firebase App Hosting Secret Manager and apphosting.yaml before saving credentials.',
      },
      { status: 400 }
    );
  }

  if (action === 'rotate_callback_token') {
    if (!existingMpesaPlain) {
      return NextResponse.json(
        { error: 'Save M-Pesa credentials for this organization before rotating its webhook token.' },
        { status: 409 }
      );
    }
    const newToken = crypto.randomBytes(24).toString('hex');
    const validated = validateAndNormalizeTenantMpesaInput(
      { callbackToken: newToken },
      {
        existing: existingMpesaPlain,
        defaultCallbackBaseUrl: resolveRequestCallbackBaseUrl(req),
      }
    );
    if (!validated.ok) {
      return NextResponse.json(
        {
          error:
            hadDecryptionFailure && vaultRuntime.mode !== 'unconfigured'
              ? `${validated.error} Existing encrypted secrets on file were encrypted under a different vault key—re-enter Consumer Key, Consumer Secret, and Passkey or mount the original vault key.`
              : validated.error,
        },
        { status: 400 }
      );
    }

    const encryptedMpesa = buildEncryptedMpesaPersistence({
      businessId,
      config: validated.config,
      uid,
      email: email || 'authorized-admin',
    });

    await gwRef.set(
      {
        businessId,
        mpesa: encryptedMpesa,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    invalidateCallbackTokenCache();

    await adminDb
      .collection('auditLogs')
      .doc()
      .set({
        businessId,
        action: 'MPESA_CALLBACK_TOKEN_ROTATED',
        performedByUid: uid,
        performedByEmail: email || 'authorized-admin',
        entityId: businessId,
        details: { organizationName: bizData.name || businessId },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      })
      .catch(() => undefined);

    const summary = await getTenantGatewaySummary({
      businessId,
      slug: String(bizData.slug || businessId),
      bizMpesaEnabled: Boolean(bizData.mpesaEnabled || bizData.settings?.modules?.mpesaStkPush),
    });
    return NextResponse.json({ success: true, gateway: summary });
  }

  if (action === 'test') {
    const validated = validateAndNormalizeTenantMpesaInput(
      {
        enabled: true,
        environment: body.environment ?? existingMpesaPlain?.environment,
        transactionType: body.transactionType ?? existingMpesaPlain?.transactionType,
        consumerKey: body.consumerKey,
        consumerSecret: body.consumerSecret,
        passkey: body.passkey,
        shortCode: body.shortCode,
        partyB: body.partyB,
        accountReference: body.accountReference,
      },
      {
        existing: existingMpesaPlain,
        generatedCallbackToken:
          existingMpesaPlain?.callbackToken || crypto.randomBytes(24).toString('hex'),
        defaultCallbackBaseUrl: resolveRequestCallbackBaseUrl(req),
      }
    );

    if (!validated.ok) {
      const safeStatus: MpesaTestStatusCode = 'configuration_incomplete';
      return NextResponse.json({
        success: true,
        ok: false,
        status: safeStatus,
        message: mapTestStatusToMessage(safeStatus),
        error: validated.error,
      }, { status: 400 });
    }

    const testCfg: MpesaConfig = {
      environment: validated.config.environment,
      consumerKey: validated.config.consumerKey,
      consumerSecret: validated.config.consumerSecret,
      passkey: validated.config.passkey,
      shortCode: validated.config.shortCode,
      partyB: validated.config.partyB,
      transactionType: validated.config.transactionType,
      callbackUrl: validated.config.callbackUrl,
      accountReference: validated.config.accountReference || undefined,
      source: 'firestore',
    };

    let testOk = false;
    let testStatus: MpesaTestStatusCode = 'service_unavailable';
    try {
      await getAccessToken(testCfg);
      testOk = true;
      testStatus = 'connection_successful';
    } catch (err: unknown) {
      testOk = false;
      testStatus = classifyDarajaTestFailure(err);
    }
    const testMsg = mapTestStatusToMessage(testStatus);

    if (gwSnap.exists && existingMpesaRaw) {
      // Opportunistically upgrade legacy plaintext secrets if stored unencrypted
      const needsVaultUpgrade =
        !isEncryptedVaultValue(existingMpesaRaw.consumerKey) ||
        !isEncryptedVaultValue(existingMpesaRaw.consumerSecret);

      await gwRef
        .set(
          {
            mpesa: {
              ...(needsVaultUpgrade && existingMpesaPlain
                ? buildEncryptedMpesaPersistence({
                    businessId,
                    config: {
                      enabled: Boolean(existingMpesaPlain.enabled),
                      environment: validated.config.environment,
                      transactionType: validated.config.transactionType,
                      consumerKey: existingMpesaPlain.consumerKey || '',
                      consumerSecret: existingMpesaPlain.consumerSecret || '',
                      passkey: existingMpesaPlain.passkey || '',
                      shortCode: String(existingMpesaPlain.shortCode || validated.config.shortCode),
                      partyB: String(existingMpesaPlain.partyB || validated.config.partyB),
                      accountReference: existingMpesaPlain.accountReference || null,
                      callbackBaseUrl: validated.config.callbackBaseUrl,
                      callbackToken: existingMpesaPlain.callbackToken || validated.config.callbackToken,
                    },
                    uid,
                    email: email || 'authorized-admin',
                  })
                : {}),
              lastTestedAt: FieldValue.serverTimestamp(),
              lastTestOk: testOk,
              lastTestStatus: testStatus,
              lastTestMessage: testMsg,
            },
          },
          { merge: true }
        )
        .catch(() => undefined);
    }

    await adminDb
      .collection('auditLogs')
      .doc()
      .set({
        businessId,
        action: 'MPESA_CONNECTION_TESTED',
        performedByUid: uid,
        performedByEmail: email || 'authorized-admin',
        entityId: businessId,
        details: {
          ok: testOk,
          status: testStatus,
          environment: testCfg.environment,
        },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      })
      .catch(() => undefined);

    return NextResponse.json({
      success: true,
      ok: testOk,
      status: testStatus,
      message: testMsg,
      environment: testCfg.environment,
    });
  }

  if (action === 'save') {
    const validated = validateAndNormalizeTenantMpesaInput(
      {
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : true,
        environment: body.environment,
        transactionType: body.transactionType,
        consumerKey: body.consumerKey,
        consumerSecret: body.consumerSecret,
        passkey: body.passkey,
        shortCode: body.shortCode,
        partyB: body.partyB,
        accountReference: body.accountReference,
      },
      {
        existing: existingMpesaPlain,
        generatedCallbackToken:
          existingMpesaPlain?.callbackToken || crypto.randomBytes(24).toString('hex'),
        defaultCallbackBaseUrl: resolveRequestCallbackBaseUrl(req),
      }
    );

    if (!validated.ok) {
      return NextResponse.json(
        {
          error:
            hadDecryptionFailure && vaultRuntime.mode !== 'unconfigured'
              ? `${validated.error} Existing encrypted secrets on file were encrypted under a different vault key—re-enter Consumer Key, Consumer Secret, and Passkey or mount the original vault key.`
              : validated.error,
        },
        { status: 400 }
      );
    }

    const cfg = validated.config;

    // Non-destructive OAuth health verification (only sanitized status saved)
    let testOk: boolean | null = null;
    let testStatus: MpesaTestStatusCode | null = null;
    let testMsg: string | null = null;
    if (cfg.enabled) {
      try {
        await getAccessToken({
          environment: cfg.environment,
          consumerKey: cfg.consumerKey,
          consumerSecret: cfg.consumerSecret,
          passkey: cfg.passkey,
          shortCode: cfg.shortCode,
          partyB: cfg.partyB,
          transactionType: cfg.transactionType,
          callbackUrl: cfg.callbackUrl,
          accountReference: cfg.accountReference || undefined,
          source: 'firestore',
        });
        testOk = true;
        testStatus = 'connection_successful';
        testMsg = mapTestStatusToMessage('connection_successful');
      } catch (err: unknown) {
        testOk = false;
        testStatus = classifyDarajaTestFailure(err);
        testMsg = mapTestStatusToMessage(testStatus);
      }
    }

    const hadExistingSecrets = Boolean(existingMpesaPlain?.consumerKey || existingMpesaPlain?.consumerSecret);
    const replacedSecrets = Boolean(
      (typeof body.consumerKey === 'string' && body.consumerKey.trim()) ||
        (typeof body.consumerSecret === 'string' && body.consumerSecret.trim()) ||
        (typeof body.passkey === 'string' && body.passkey.trim())
    );
    const prevEnv = existingMpesaPlain?.environment;
    const prevEnabled = existingMpesaPlain?.enabled;

    const encryptedPayload = buildEncryptedMpesaPersistence({
      businessId,
      config: cfg,
      uid,
      email: email || 'authorized-admin',
    });

    const batch = adminDb.batch();
    batch.set(
      gwRef,
      {
        businessId,
        mpesa: {
          ...encryptedPayload,
          ...(testOk !== null && testStatus
            ? {
                lastTestedAt: FieldValue.serverTimestamp(),
                lastTestOk: testOk,
                lastTestStatus: testStatus,
                lastTestMessage: testMsg,
              }
            : {}),
        },
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    batch.update(bizRef, {
      mpesaEnabled: cfg.enabled,
      'settings.modules.mpesaStkPush': cfg.enabled,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();
    invalidateCallbackTokenCache();

    // Immutable security audit events (zero secret fields written)
    const auditEvents: Array<{ action: string; details: Record<string, unknown> }> = [];
    if (!hadExistingSecrets) {
      auditEvents.push({
        action: 'MPESA_CREDENTIALS_ADDED',
        details: {
          organizationName: bizData.name || businessId,
          environment: cfg.environment,
          transactionType: cfg.transactionType,
          shortCode: cfg.shortCode,
          partyB: cfg.partyB,
        },
      });
    } else if (replacedSecrets) {
      auditEvents.push({
        action: 'MPESA_CREDENTIALS_REPLACED',
        details: {
          organizationName: bizData.name || businessId,
          environment: cfg.environment,
          shortCode: cfg.shortCode,
          partyB: cfg.partyB,
        },
      });
    }
    if (prevEnv && prevEnv !== cfg.environment) {
      auditEvents.push({
        action: 'MPESA_ENVIRONMENT_CHANGED',
        details: { from: prevEnv, to: cfg.environment },
      });
    }
    if (prevEnabled !== cfg.enabled) {
      auditEvents.push({
        action: cfg.enabled ? 'MPESA_GATEWAY_ENABLED' : 'MPESA_GATEWAY_DISABLED',
        details: { environment: cfg.environment },
      });
    }
    if (auditEvents.length === 0) {
      auditEvents.push({
        action: 'MPESA_GATEWAY_CONFIG_UPDATED',
        details: {
          organizationName: bizData.name || businessId,
          enabled: cfg.enabled,
          environment: cfg.environment,
          transactionType: cfg.transactionType,
          shortCode: cfg.shortCode,
          partyB: cfg.partyB,
        },
      });
    }

    await Promise.all(
      auditEvents.map((ev) =>
        adminDb!
          .collection('auditLogs')
          .doc()
          .set({
            businessId,
            action: ev.action,
            performedByUid: uid,
            performedByEmail: email || 'authorized-admin',
            entityId: businessId,
            details: ev.details,
            timestamp: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
          })
          .catch(() => undefined)
      )
    );

    const summary = await getTenantGatewaySummary({
      businessId,
      slug: String(bizData.slug || businessId),
      bizMpesaEnabled: cfg.enabled,
    });

    return NextResponse.json({
      success: true,
      gateway: summary,
      oauthTest:
        testOk !== null && testStatus
          ? { ok: testOk, status: testStatus, message: testMsg }
          : null,
    });
  }

  return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
}
