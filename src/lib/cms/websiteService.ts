import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { PublicWebsiteSettings } from './types';
import { resolveEditorBusinessId } from './egertonCmsService';

const SETTINGS_COLLECTION = 'websiteSettings';
const EGERTON_DOC = 'egertonWebsite';

export const DEFAULT_WEBSITE_SETTINGS: PublicWebsiteSettings = {
  isActive: false, // Inactive by default until activated by admin
  comingSoonTitle: 'Egerton Campus Cruisers Staging Portal',
  comingSoonMessage:
    'The official Egerton Campus Cruisers public web platform is undergoing final calibration. Active student bike rentals and smart locks remain fully online on the Rider Portal.',
  launchDate: 'Launching Soon',
  allowAdminPreview: true,
  contactEmail: 'cruisers@egerton.ac.ke',
  contactPhone: '+254 700 000 000',
  updatedAt: new Date().toISOString(),
};

/**
 * Client-side fetch for public website activation status
 */
export async function getWebsiteActivationClient(): Promise<PublicWebsiteSettings> {
  if (!db) return DEFAULT_WEBSITE_SETTINGS;
  try {
    const docRef = doc(db, SETTINGS_COLLECTION, EGERTON_DOC);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return snap.data() as PublicWebsiteSettings;
    }
  } catch (err) {
    console.warn('[Website Activation Client] Read error:', err);
  }
  return DEFAULT_WEBSITE_SETTINGS;
}

/**
 * Super Admin function: Activate or Deactivate Public Website
 */
export async function setWebsiteActivationState(
  isActive: boolean,
  user?: { name?: string | null; email?: string | null } | string
): Promise<PublicWebsiteSettings> {
  const current = await getWebsiteActivationClient();
  const now = new Date().toISOString();
  let userName = 'Platform Admin';
  if (typeof user === 'string') {
    userName = user;
  } else if (user) {
    userName = user.name || user.email || 'Platform Admin';
  }

  const updated: PublicWebsiteSettings = {
    ...current,
    isActive,
    updatedAt: now,
  };

  if (isActive) {
    updated.activatedAt = now;
    updated.activatedBy = userName;
  } else {
    updated.deactivatedAt = now;
    updated.deactivatedBy = userName;
  }

  if (db) {
    const docRef = doc(db, SETTINGS_COLLECTION, EGERTON_DOC);
    await setDoc(docRef, { ...updated, editorBusinessId: resolveEditorBusinessId() }, { merge: true });
  }

  return updated;
}

/**
 * Update general coming soon messages or metadata
 */
export async function updateWebsiteConfiguration(
  settings: Partial<PublicWebsiteSettings>
): Promise<PublicWebsiteSettings> {
  const current = await getWebsiteActivationClient();
  const now = new Date().toISOString();
  const merged: PublicWebsiteSettings = {
    ...current,
    ...settings,
    updatedAt: now,
  };

  if (db) {
    const docRef = doc(db, SETTINGS_COLLECTION, EGERTON_DOC);
    await setDoc(docRef, { ...merged, editorBusinessId: resolveEditorBusinessId() }, { merge: true });
  }

  return merged;
}
