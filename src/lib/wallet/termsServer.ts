import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { walletSettingsDocRef } from './accounts';
import { getOrgWalletConfigBundle } from './config';
import {
  CURRENT_WALLET_TERMS_VERSION,
  getWalletTermsDocument,
  isValidWalletTermsVersion,
  sanitizeWalletTermsVersion,
  suggestNextWalletTermsVersion,
  validateAndNormalizeWalletTermsInput,
  type WalletTermsDocument,
  type WalletTermsSection,
} from './terms';

export type WalletTermsSource = 'ORG_CUSTOM' | 'PLATFORM_ARCHIVE' | 'PLATFORM_DEFAULT';

export interface ResolvedWalletTermsDocument extends WalletTermsDocument {
  source: WalletTermsSource;
  changeNote?: string | null;
  updatedByEmail?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
}

export interface WalletTermsVersionListItem {
  version: string;
  source: WalletTermsSource;
  isActive: boolean;
  acceptanceCount: number;
  effectiveDate: string;
  legalReviewStatus: WalletTermsDocument['legalReviewStatus'];
  title: string;
  changeNote: string | null;
  updatedByEmail: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  document: WalletTermsDocument;
}

function tsToIso(val: unknown): string | null {
  if (!val) return null;
  const maybe = val as { toDate?: () => Date; seconds?: number };
  if (typeof maybe.toDate === 'function') return maybe.toDate().toISOString();
  if (typeof maybe.seconds === 'number') return new Date(maybe.seconds * 1000).toISOString();
  if (typeof val === 'string') return val;
  return null;
}

export function orgTermsVersionsCollectionRef(businessId: string) {
  if (!adminDb) throw new Error('Database not initialized');
  return adminDb.collection('businesses').doc(businessId).collection('walletTermsVersions');
}

export function orgTermsAcceptancesCollectionRef(businessId: string) {
  if (!adminDb) throw new Error('Database not initialized');
  return adminDb.collection('businesses').doc(businessId).collection('walletTermsAcceptances');
}

function mapStoredDocToTerms(
  data: Record<string, unknown>,
  fallbackVersion: string,
  source: WalletTermsSource
): ResolvedWalletTermsDocument {
  const version = String(data.version || fallbackVersion).trim();
  const base = getWalletTermsDocument(version);
  const rawSections = Array.isArray(data.sections) ? (data.sections as WalletTermsSection[]) : base.sections;
  return {
    version,
    effectiveDate: String(data.effectiveDate || base.effectiveDate),
    legalReviewStatus:
      data.legalReviewStatus === 'COUNSEL_REVIEWED'
        ? 'COUNSEL_REVIEWED'
        : 'DRAFT_PENDING_KENYAN_COUNSEL_REVIEW',
    ...(typeof data.legalCounselNote === 'string' && data.legalCounselNote.trim()
      ? { legalCounselNote: data.legalCounselNote.trim() }
      : {}),
    title: String(data.title || base.title),
    subtitle: String(data.subtitle ?? base.subtitle),
    sections: rawSections,
    source,
    changeNote: typeof data.changeNote === 'string' ? data.changeNote : null,
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : null,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

/**
 * Resolves the authoritative Wallet Terms document for a specific organization & version.
 * Precedence:
 *   1. Organization custom version in businesses/{businessId}/walletTermsVersions/{safeVer}
 *   2. Immutable platform legal snapshot in platformLegalDocuments/walletTerms_{safeVer}
 *   3. Code baseline registry (TERMS_2026_11_V1)
 */
export async function resolveOrgWalletTermsDocument(
  businessId: string,
  requestedVersion?: string | null
): Promise<ResolvedWalletTermsDocument> {
  const version = String(requestedVersion || CURRENT_WALLET_TERMS_VERSION).trim() || CURRENT_WALLET_TERMS_VERSION;
  const safeVer = sanitizeWalletTermsVersion(version);

  if (adminDb && businessId && isValidWalletTermsVersion(version)) {
    const [orgSnap, platSnap] = await Promise.all([
      orgTermsVersionsCollectionRef(businessId).doc(safeVer).get(),
      adminDb.collection('platformLegalDocuments').doc(`walletTerms_${safeVer}`).get(),
    ]);
    if (orgSnap.exists) {
      return mapStoredDocToTerms(orgSnap.data() as Record<string, unknown>, version, 'ORG_CUSTOM');
    }
    if (platSnap.exists) {
      return mapStoredDocToTerms(platSnap.data() as Record<string, unknown>, version, 'PLATFORM_ARCHIVE');
    }
  }

  const base = getWalletTermsDocument(version);
  return {
    ...base,
    source: 'PLATFORM_DEFAULT',
    changeNote: null,
    updatedByEmail: null,
    createdAt: null,
    updatedAt: null,
  };
}

/**
 * Lists all Terms of Service versions available for an organization along with customer acceptance counts.
 */
export async function listOrgWalletTermsVersions(businessId: string): Promise<{
  activeVersion: string;
  activeDocument: ResolvedWalletTermsDocument;
  suggestedNextVersion: string;
  versions: WalletTermsVersionListItem[];
}> {
  if (!adminDb) throw new Error('Database not initialized');
  const [bundle, orgVersionsSnap, acceptancesSnap] = await Promise.all([
    getOrgWalletConfigBundle(businessId),
    orgTermsVersionsCollectionRef(businessId).orderBy('createdAt', 'desc').get().catch(() =>
      orgTermsVersionsCollectionRef(businessId).get()
    ),
    orgTermsAcceptancesCollectionRef(businessId).get(),
  ]);

  const activeVersion =
    bundle.orgSettings.termsVersion || bundle.platformConfig.currentTermsVersion || CURRENT_WALLET_TERMS_VERSION;

  const counts = new Map<string, number>();
  for (const doc of acceptancesSnap.docs) {
    const v = String(doc.data()?.termsVersion || '').trim();
    if (v) counts.set(v, (counts.get(v) || 0) + 1);
  }

  const byVersion = new Map<string, WalletTermsVersionListItem>();

  for (const snap of orgVersionsSnap.docs) {
    const resolved = mapStoredDocToTerms(snap.data() as Record<string, unknown>, snap.id, 'ORG_CUSTOM');
    byVersion.set(resolved.version, {
      version: resolved.version,
      source: 'ORG_CUSTOM',
      isActive: resolved.version === activeVersion,
      acceptanceCount: counts.get(resolved.version) || 0,
      effectiveDate: resolved.effectiveDate,
      legalReviewStatus: resolved.legalReviewStatus,
      title: resolved.title,
      changeNote: resolved.changeNote ?? null,
      updatedByEmail: resolved.updatedByEmail ?? null,
      createdAt: resolved.createdAt ?? null,
      updatedAt: resolved.updatedAt ?? null,
      document: {
        version: resolved.version,
        effectiveDate: resolved.effectiveDate,
        legalReviewStatus: resolved.legalReviewStatus,
        ...(resolved.legalCounselNote ? { legalCounselNote: resolved.legalCounselNote } : {}),
        title: resolved.title,
        subtitle: resolved.subtitle,
        sections: resolved.sections,
      },
    });
  }

  if (!byVersion.has(CURRENT_WALLET_TERMS_VERSION)) {
    const def = getWalletTermsDocument(CURRENT_WALLET_TERMS_VERSION);
    byVersion.set(def.version, {
      version: def.version,
      source: 'PLATFORM_DEFAULT',
      isActive: def.version === activeVersion,
      acceptanceCount: counts.get(def.version) || 0,
      effectiveDate: def.effectiveDate,
      legalReviewStatus: def.legalReviewStatus,
      title: def.title,
      changeNote: 'Cycleflow platform baseline template',
      updatedByEmail: 'Cycleflow Platform',
      createdAt: null,
      updatedAt: null,
      document: def,
    });
  }

  const activeDocument = await resolveOrgWalletTermsDocument(businessId, activeVersion);
  if (!byVersion.has(activeVersion)) {
    byVersion.set(activeVersion, {
      version: activeDocument.version,
      source: activeDocument.source,
      isActive: true,
      acceptanceCount: counts.get(activeDocument.version) || 0,
      effectiveDate: activeDocument.effectiveDate,
      legalReviewStatus: activeDocument.legalReviewStatus,
      title: activeDocument.title,
      changeNote: activeDocument.changeNote ?? null,
      updatedByEmail: activeDocument.updatedByEmail ?? null,
      createdAt: activeDocument.createdAt ?? null,
      updatedAt: activeDocument.updatedAt ?? null,
      document: {
        version: activeDocument.version,
        effectiveDate: activeDocument.effectiveDate,
        legalReviewStatus: activeDocument.legalReviewStatus,
        ...(activeDocument.legalCounselNote ? { legalCounselNote: activeDocument.legalCounselNote } : {}),
        title: activeDocument.title,
        subtitle: activeDocument.subtitle,
        sections: activeDocument.sections,
      },
    });
  }

  const versions = Array.from(byVersion.values()).sort((a, b) => {
    if (a.isActive && !b.isActive) return -1;
    if (!a.isActive && b.isActive) return 1;
    const tA = a.updatedAt || a.createdAt || a.effectiveDate;
    const tB = b.updatedAt || b.createdAt || b.effectiveDate;
    return tB.localeCompare(tA);
  });

  const suggestedNextVersion = suggestNextWalletTermsVersion(
    activeVersion,
    versions.map((v) => v.version)
  );

  return {
    activeVersion,
    activeDocument,
    suggestedNextVersion,
    versions,
  };
}

export type SaveTermsResult =
  | { ok: true; document: ResolvedWalletTermsDocument; activeVersion: string }
  | { ok: false; status: number; error: string };

/**
 * Publishes or updates organization Digital Wallet Terms of Service.
 * - PUBLISH_NEW_VERSION: writes an immutable new version snapshot & sets walletSettings/configuration.termsVersion.
 * - AMEND_DRAFT: updates an existing organization-owned version ONLY when 0 customers have accepted it.
 */
export async function saveOrgWalletTermsDocument(params: {
  businessId: string;
  input: unknown;
  mode: 'PUBLISH_NEW_VERSION' | 'AMEND_DRAFT';
  changeNote?: string;
  actorUid: string;
  actorEmail: string;
}): Promise<SaveTermsResult> {
  if (!adminDb) return { ok: false, status: 500, error: 'Database not initialized' };

  const validation = validateAndNormalizeWalletTermsInput(params.input);
  if (!validation.ok) {
    return { ok: false, status: 400, error: validation.error };
  }
  const doc = validation.document;
  const safeVer = sanitizeWalletTermsVersion(doc.version);
  const changeNote = String(params.changeNote || '').trim().slice(0, 300) || null;

  if (doc.version === CURRENT_WALLET_TERMS_VERSION && params.mode === 'AMEND_DRAFT') {
    return {
      ok: false,
      status: 409,
      error: `Platform baseline version ${CURRENT_WALLET_TERMS_VERSION} is read-only. Save your edits as a new version instead.`,
    };
  }

  const verRef = orgTermsVersionsCollectionRef(params.businessId).doc(safeVer);
  const settingsRef = walletSettingsDocRef(params.businessId);
  const acceptancesQuery = orgTermsAcceptancesCollectionRef(params.businessId)
    .where('termsVersion', '==', doc.version)
    .limit(1);

  try {
    await adminDb.runTransaction(async (t) => {
      const [existingVerSnap, accSnap, settingsSnap] = await Promise.all([
        t.get(verRef),
        t.get(acceptancesQuery),
        t.get(settingsRef),
      ]);

      if (params.mode === 'PUBLISH_NEW_VERSION') {
        if (existingVerSnap.exists || doc.version === CURRENT_WALLET_TERMS_VERSION) {
          throw new Error(`VERSION_EXISTS:${doc.version}`);
        }
        t.create(verRef, {
          businessId: params.businessId,
          type: 'WALLET_TERMS',
          ...doc,
          changeNote: changeNote || 'Published updated Wallet Terms of Service',
          createdByUid: params.actorUid,
          createdByEmail: params.actorEmail,
          updatedByUid: params.actorUid,
          updatedByEmail: params.actorEmail,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        if (!existingVerSnap.exists) {
          throw new Error(`DRAFT_NOT_FOUND:${doc.version}`);
        }
        if (!accSnap.empty) {
          throw new Error(`ALREADY_ACCEPTED:${doc.version}`);
        }
        t.set(
          verRef,
          {
            ...doc,
            changeNote: changeNote || existingVerSnap.data()?.changeNote || 'Amended before customer acceptance',
            updatedByUid: params.actorUid,
            updatedByEmail: params.actorEmail,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }

      const prevVersion = settingsSnap.exists ? String(settingsSnap.data()?.termsVersion || '') : null;
      t.set(
        settingsRef,
        {
          termsVersion: doc.version,
          termsUpdatedBy: params.actorEmail || params.actorUid,
          termsUpdatedAt: FieldValue.serverTimestamp(),
          updatedBy: params.actorEmail || params.actorUid,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      const auditRef = adminDb!.collection('auditLogs').doc();
      t.set(auditRef, {
        id: auditRef.id,
        businessId: params.businessId,
        action: params.mode === 'PUBLISH_NEW_VERSION' ? 'WALLET_TERMS_PUBLISHED' : 'WALLET_TERMS_AMENDED',
        performedByUid: params.actorUid,
        performedByEmail: params.actorEmail,
        entityId: doc.version,
        details: {
          previousTermsVersion: prevVersion,
          newTermsVersion: doc.version,
          legalReviewStatus: doc.legalReviewStatus,
          sectionCount: doc.sections.length,
          changeNote,
        },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    const resolved = await resolveOrgWalletTermsDocument(params.businessId, doc.version);
    return { ok: true, document: resolved, activeVersion: doc.version };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('VERSION_EXISTS:')) {
      return {
        ok: false,
        status: 409,
        error: `Terms version "${doc.version}" already exists. Use a new version identifier so historical customer acceptances remain intact.`,
      };
    }
    if (msg.startsWith('DRAFT_NOT_FOUND:')) {
      return {
        ok: false,
        status: 404,
        error: `Custom terms version "${doc.version}" does not exist yet. Publish it as a new version.`,
      };
    }
    if (msg.startsWith('ALREADY_ACCEPTED:')) {
      return {
        ok: false,
        status: 409,
        error: `Customers have already accepted version "${doc.version}". Save these changes as a new version instead so existing consent records remain unaltered.`,
      };
    }
    return { ok: false, status: 500, error: 'Failed to save Wallet Terms of Service.' };
  }
}

/**
 * Switches an organization's active Terms of Service back to a previously published version
 * or the platform default baseline without deleting any historical versions.
 */
export async function activateOrgWalletTermsVersion(params: {
  businessId: string;
  version: string;
  actorUid: string;
  actorEmail: string;
}): Promise<SaveTermsResult> {
  if (!adminDb) return { ok: false, status: 500, error: 'Database not initialized' };
  const version = String(params.version || '').trim();
  if (!isValidWalletTermsVersion(version)) {
    return { ok: false, status: 400, error: 'Invalid terms version identifier.' };
  }

  const safeVer = sanitizeWalletTermsVersion(version);
  const verSnap = await orgTermsVersionsCollectionRef(params.businessId).doc(safeVer).get();
  if (!verSnap.exists && version !== CURRENT_WALLET_TERMS_VERSION) {
    return { ok: false, status: 404, error: `Terms version "${version}" was not found for this organization.` };
  }

  const settingsRef = walletSettingsDocRef(params.businessId);
  await adminDb.runTransaction(async (t) => {
    const settingsSnap = await t.get(settingsRef);
    const prevVersion = settingsSnap.exists ? String(settingsSnap.data()?.termsVersion || '') : null;

    t.set(
      settingsRef,
      {
        termsVersion: version,
        termsUpdatedBy: params.actorEmail || params.actorUid,
        termsUpdatedAt: FieldValue.serverTimestamp(),
        updatedBy: params.actorEmail || params.actorUid,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    const auditRef = adminDb!.collection('auditLogs').doc();
    t.set(auditRef, {
      id: auditRef.id,
      businessId: params.businessId,
      action: 'WALLET_TERMS_VERSION_ACTIVATED',
      performedByUid: params.actorUid,
      performedByEmail: params.actorEmail,
      entityId: version,
      details: { previousTermsVersion: prevVersion, activeTermsVersion: version },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  const resolved = await resolveOrgWalletTermsDocument(params.businessId, version);
  return { ok: true, document: resolved, activeVersion: version };
}
