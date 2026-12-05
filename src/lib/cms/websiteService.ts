import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase/client';
import { PublicWebsiteSettings } from './types';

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
  let userName = 'Platform Admin';
  if (typeof user === 'string') {
    userName = user;
  } else if (user) {
    userName = user.name || user.email || 'Platform Admin';
  }

  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Authentication session required to update website activation.');
  }

  const res = await fetch('/api/cms/website-settings', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ isActive, actorName: userName }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to update website activation.');
  }
  return (data.settings || { ...DEFAULT_WEBSITE_SETTINGS, isActive }) as PublicWebsiteSettings;
}

/**
 * Update general coming soon messages or metadata
 */
export async function updateWebsiteConfiguration(
  settings: Partial<PublicWebsiteSettings>
): Promise<PublicWebsiteSettings> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Authentication session required to update website settings.');
  }

  const res = await fetch('/api/cms/website-settings', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(settings),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to update website settings.');
  }
  return (data.settings || DEFAULT_WEBSITE_SETTINGS) as PublicWebsiteSettings;
}
