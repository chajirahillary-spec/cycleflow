export const DEFAULT_FIREBASE_PROJECT_ID = 'swift-pedals';
export const DEFAULT_FIREBASE_STORAGE_BUCKET = 'swift-pedals.firebasestorage.app';

interface ParsedFirebaseConfig {
  projectId?: unknown;
  storageBucket?: unknown;
}

function parseFirebaseJsonConfig(raw?: string): ParsedFirebaseConfig | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' ? (parsed as ParsedFirebaseConfig) : null;
  } catch {
    return null;
  }
}

export function normalizeStorageBucketName(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^gs:\/\//i, '')
    .replace(/\/+$/, '')
    .trim();
  return cleaned || null;
}

export function resolveFirebaseProjectId(
  env: Record<string, string | undefined> = process.env
): string {
  const firebaseConfig = parseFirebaseJsonConfig(env.FIREBASE_CONFIG);
  const webappConfig = parseFirebaseJsonConfig(env.FIREBASE_WEBAPP_CONFIG);

  const candidates = [
    env.FIREBASE_PROJECT_ID,
    env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    env.GCLOUD_PROJECT,
    env.GOOGLE_CLOUD_PROJECT,
    typeof firebaseConfig?.projectId === 'string' ? firebaseConfig.projectId : undefined,
    typeof webappConfig?.projectId === 'string' ? webappConfig.projectId : undefined,
    DEFAULT_FIREBASE_PROJECT_ID,
  ];

  for (const candidate of candidates) {
    const cleaned =
      typeof candidate === 'string' ? candidate.trim().replace(/^["']|["']$/g, '') : '';
    if (cleaned) return cleaned;
  }
  return DEFAULT_FIREBASE_PROJECT_ID;
}

export function resolveFirebaseStorageBucket(
  env: Record<string, string | undefined> = process.env
): string {
  const firebaseConfig = parseFirebaseJsonConfig(env.FIREBASE_CONFIG);
  const webappConfig = parseFirebaseJsonConfig(env.FIREBASE_WEBAPP_CONFIG);

  const candidates = [
    env.FIREBASE_STORAGE_BUCKET,
    env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    typeof firebaseConfig?.storageBucket === 'string' ? firebaseConfig.storageBucket : undefined,
    typeof webappConfig?.storageBucket === 'string' ? webappConfig.storageBucket : undefined,
  ];

  for (const candidate of candidates) {
    const normalized = normalizeStorageBucketName(candidate);
    if (normalized) return normalized;
  }

  const projectId = resolveFirebaseProjectId(env);
  return projectId === DEFAULT_FIREBASE_PROJECT_ID
    ? DEFAULT_FIREBASE_STORAGE_BUCKET
    : `${projectId}.firebasestorage.app`;
}

export function buildFirebaseDownloadUrl(
  bucketName: string,
  storagePath: string,
  downloadToken: string
): string {
  const normalizedBucket = normalizeStorageBucketName(bucketName);
  if (!normalizedBucket) {
    throw new Error('Firebase Storage bucket name is missing or invalid.');
  }
  const normalizedPath = storagePath.replace(/^\/+/, '');
  return `https://firebasestorage.googleapis.com/v0/b/${normalizedBucket}/o/${encodeURIComponent(
    normalizedPath
  )}?alt=media&token=${encodeURIComponent(downloadToken)}`;
}
