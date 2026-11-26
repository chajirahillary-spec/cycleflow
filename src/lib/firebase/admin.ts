import { getApps, initializeApp, cert, App } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';
import { getAuth, Auth } from 'firebase-admin/auth';
import { getStorage, Storage } from 'firebase-admin/storage';
import {
  resolveFirebaseProjectId,
  resolveFirebaseStorageBucket,
} from './storageConfig';

const getDecodedPrivateKey = () => {
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (!privateKey) return undefined;
  return privateKey.replace(/^"|"$/g, '').replace(/\\n/g, '\n');
};

const projectId = resolveFirebaseProjectId(process.env);
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = getDecodedPrivateKey();
const storageBucket = resolveFirebaseStorageBucket(process.env);

// Clock Skew Compensation:
// If the host system clock is out of sync with Google's time servers,
// Google's OAuth2 endpoints reject service account JWTs with "16 UNAUTHENTICATED: ACCESS_TOKEN_EXPIRED".
// We detect and compensate for any clock skew (>30s) against Google's HTTP Date header once per process.
if (typeof global !== 'undefined' && !(global as any).__firebaseClockSynced) {
  (global as any).__firebaseClockSynced = true;
  if (process.platform === 'win32') {
    try {
      const cp = require('child_process');
      const out = cp.execSync('curl.exe -sI https://www.google.com', { timeout: 8000 }).toString();
    const match = out.match(/date:\s*([^\r\n]+)/i);
    if (match) {
      const serverTime = new Date(match[1]).getTime();
      const diffMs = serverTime - Date.now();
      if (Math.abs(diffMs) > 30000) {
        console.warn(`[Firebase Admin] System clock drift detected: ${Math.round(diffMs / 1000)}s offset. Applying runtime compensation.`);
        const originalDateNow = Date.now;
        Date.now = () => originalDateNow() + diffMs;
        const OriginalDate = Date;
        (global as any).Date = class extends OriginalDate {
          constructor(...args: any[]) {
            if (args.length === 0) {
              super(originalDateNow() + diffMs);
            } else {
              // @ts-ignore
              super(...args);
            }
          }
          static override now() {
            return originalDateNow() + diffMs;
          }
        };
      }
    }
    } catch {
      // Offline or curl unavailable — proceed with system clock
    }
  }
}

let app: App | undefined;

if (!getApps().length) {
  try {
    if (clientEmail && privateKey && projectId) {
      app = initializeApp({
        credential: cert({ projectId: projectId!, clientEmail, privateKey }),
        storageBucket,
      });
    } else {
      // Fallback — useful in Google Cloud environments with ADC
      app = initializeApp({ projectId, storageBucket });
    }
  } catch (error) {
    console.error('Firebase Admin SDK failed to initialize:', error);
  }
} else {
  app = getApps()[0];
}

export const adminDb: Firestore | null = app ? getFirestore(app) : null;
if (adminDb) {
  try {
    adminDb.settings({ ignoreUndefinedProperties: true });
  } catch {
    // Settings can only be applied once per process; ignore if already initialized
  }
}
export const adminAuth: Auth | null = app ? getAuth(app) : null;
export const adminStorage: Storage | null = app ? getStorage(app) : null;
export const adminStorageBucketName: string = storageBucket;
export function getAdminStorageBucket(bucketName?: string) {
  if (!adminStorage) return null;
  return adminStorage.bucket(bucketName || adminStorageBucketName);
}
export { app as adminApp };
