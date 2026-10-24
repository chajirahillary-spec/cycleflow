import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { 
  getFirestore, 
  initializeFirestore, 
  persistentLocalCache, 
  persistentMultipleTabManager 
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyC2aDnKq2ALvCEDgZidQazAO3Gw4U25AJw',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'swift-pedals.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'swift-pedals',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'swift-pedals.firebasestorage.app',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '801041107103',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '1:801041107103:web:55db247689b0d2ef75baaa',
};

// Prevent re-initialization and ensure valid project configuration is always active
const app = getApps().length === 0 
  ? initializeApp(firebaseConfig) 
  : getApp();

export const auth = getAuth(app);

// Filter out benign secondary-tab lease notifications from Firebase SDK multi-tab manager
if (typeof window !== 'undefined') {
  const isLeaseMsg = (arg: any) =>
    typeof arg === 'string' &&
    (arg.includes('Failed to obtain primary lease') ||
     arg.includes('Backfill Indexes') ||
     arg.includes('primary lease'));

  const origWarn = console.warn;
  console.warn = (...args: any[]) => {
    if (isLeaseMsg(args[0])) return;
    origWarn.apply(console, args);
  };

  const origError = console.error;
  console.error = (...args: any[]) => {
    if (isLeaseMsg(args[0])) return;
    origError.apply(console, args);
  };
}

// Enable persistent IndexedDB local cache for fast offline access and reduced Firestore read costs
let firestoreDb;
try {
  firestoreDb = initializeFirestore(app, {
    localCache: persistentLocalCache({
      cacheSizeBytes: 10 * 1024 * 1024,
      tabManager: persistentMultipleTabManager()
    })
  });
} catch (e) {
  firestoreDb = getFirestore(app);
}

export const db = firestoreDb;
export const storage = getStorage(app);
export default app;
