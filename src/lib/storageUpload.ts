/**
 * Firebase Storage Upload Helper
 * Handles file validation, resumable uploads with progress callbacks, and URL resolution.
 */

import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import { storage } from '@/lib/firebase/client';

export interface UploadResult {
  downloadUrl: string;
  storagePath: string;
  fileName: string;
  sizeBytes: number;
}

export interface UploadProgressCallback {
  (percent: number, transferredBytes: number, totalBytes: number): void;
}

const MAX_IMAGE_SIZE_BYTES = 15 * 1024 * 1024; // 15MB
const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/svg+xml',
  'image/x-icon',
  'image/vnd.microsoft.icon',
];

const EXTENSION_MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
};

const MIME_NORMALIZATION_MAP: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/x-png': 'image/png',
  'image/svg': 'image/svg+xml',
  'image/ico': 'image/x-icon',
  'application/ico': 'image/x-icon',
};

/**
 * Infers a canonical image MIME type from File.type and filename extension.
 * Windows and macOS browsers often report "" for .svg and .ico files.
 */
export function inferImageMimeType(file: Pick<File, 'type' | 'name'>): string {
  const rawType = (file.type || '').trim().toLowerCase();
  if (rawType) {
    const normalized = MIME_NORMALIZATION_MAP[rawType] || rawType;
    if (ALLOWED_MIME_TYPES.includes(normalized)) {
      return normalized;
    }
  }

  const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';
  if (ext && EXTENSION_MIME_MAP[ext]) {
    return EXTENSION_MIME_MAP[ext];
  }

  return rawType;
}

/**
 * Resolves upload-safe File metadata with a normalized MIME type matching storage.rules.
 */
export function resolveStorageUploadFile(file: File): {
  file: File;
  contentType: string;
  extension: string;
  isVectorOrIcon: boolean;
} {
  const contentType = inferImageMimeType(file);
  const extension = (file.name || '').split('.').pop()?.toLowerCase() || '';
  const isVectorOrIcon =
    contentType === 'image/svg+xml' ||
    contentType === 'image/x-icon' ||
    contentType === 'image/vnd.microsoft.icon' ||
    extension === 'svg' ||
    extension === 'ico';

  return { file, contentType, extension, isVectorOrIcon };
}

/**
 * Validates an image file before upload (supports empty OS MIME for .svg/.ico via extension lookup).
 */
export function validateImageFile(
  file: File,
  maxSizeBytes: number = MAX_IMAGE_SIZE_BYTES
): { valid: boolean; error?: string; resolvedContentType?: string } {
  if (!file) {
    return { valid: false, error: 'No file selected.' };
  }

  const resolvedType = inferImageMimeType(file);
  if (!resolvedType || !ALLOWED_MIME_TYPES.includes(resolvedType)) {
    return {
      valid: false,
      error: `Invalid file type "${file.type || file.name}". Allowed: JPG, PNG, WEBP, GIF, AVIF, SVG, ICO.`,
    };
  }

  if (file.size === 0) {
    return { valid: false, error: 'Selected image file is empty (0 bytes).' };
  }

  if (file.size >= maxSizeBytes) {
    return {
      valid: false,
      error: `File size (${(file.size / (1024 * 1024)).toFixed(1)}MB) exceeds maximum limit of ${(maxSizeBytes / (1024 * 1024)).toFixed(0)}MB.`,
    };
  }

  return { valid: true, resolvedContentType: resolvedType };
}

/**
 * Validates a file specifically for CMS/Storage uploads and returns normalized metadata.
 */
export function validateStorageImageFile(
  file: File,
  maxSizeBytes: number = MAX_IMAGE_SIZE_BYTES
): { valid: boolean; error?: string; contentType: string; isVectorOrIcon: boolean } {
  const validation = validateImageFile(file, maxSizeBytes);
  const resolved = resolveStorageUploadFile(file);
  return {
    valid: validation.valid,
    error: validation.error,
    contentType: validation.resolvedContentType || resolved.contentType,
    isVectorOrIcon: resolved.isVectorOrIcon,
  };
}

/**
 * Uploads an image to Firebase Storage with live progress updates
 */
export async function uploadImageWithProgress(
  file: File,
  storageFolder: 'gallery' | 'blog' | 'events',
  entityId: string,
  onProgress?: UploadProgressCallback
): Promise<UploadResult> {
  const validation = validateStorageImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  if (!storage) {
    throw new Error('Firebase Storage is not initialized.');
  }

  // Generate safe filename
  const cleanName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
  const timestamp = Date.now();
  const storagePath = `${storageFolder}/${entityId}/${timestamp}_${cleanName}`;
  const storageRef = ref(storage, storagePath);

  const uploadTask = uploadBytesResumable(storageRef, file, {
    contentType: validation.contentType,
    customMetadata: {
      originalName: file.name,
      uploadedAt: new Date().toISOString(),
    },
  });

  return new Promise((resolve, reject) => {
    uploadTask.on(
      'state_changed',
      (snapshot) => {
        const percent = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
        if (onProgress) {
          onProgress(percent, snapshot.bytesTransferred, snapshot.totalBytes);
        }
      },
      (error) => {
        console.error('[Storage Upload Error]:', error);
        reject(error);
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
          resolve({
            downloadUrl,
            storagePath,
            fileName: file.name,
            sizeBytes: file.size,
          });
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

/**
 * Deletes a file from Firebase Storage
 */
export async function deleteStorageFile(storagePath: string): Promise<boolean> {
  if (!storage || !storagePath) return false;
  try {
    const fileRef = ref(storage, storagePath);
    await deleteObject(fileRef);
    return true;
  } catch (err) {
    console.warn('[Storage Delete Warning] Could not delete file:', storagePath, err);
    return false;
  }
}
