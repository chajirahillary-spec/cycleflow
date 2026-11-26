/**
 * Client-side Image Validation, Normalization and Optimization Pipeline
 * Strips EXIF metadata, resizes excessive dimensions, converts to WebP,
 * and detects corrupt image files before uploading to Firebase Storage.
 */

export interface ImageValidationResult {
  valid: boolean;
  error?: string;
  width?: number;
  height?: number;
  mimeType?: string;
  fileSizeBytes: number;
}

export interface ImageOptimizationOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  convertToWebP?: boolean;
}

export interface ImageOptimizationResult {
  file: File;
  width: number;
  height: number;
  luminance?: number;
  mimeType: string;
  originalSizeBytes: number;
  optimizedSizeBytes: number;
  compressionRatio: number;
  wasOptimized: boolean;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/svg+xml',
]);

const MAX_RAW_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB max before client optimization

/**
 * Validates file headers, mime type, size, and tests image decoding to detect corrupt files.
 */
export async function validateImageFile(file: File): Promise<ImageValidationResult> {
  if (!file) {
    return { valid: false, error: 'No file provided.', fileSizeBytes: 0 };
  }

  if (file.size <= 0) {
    return { valid: false, error: `File "${file.name}" is empty (0 bytes).`, fileSizeBytes: 0 };
  }

  if (file.size > MAX_RAW_FILE_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `File "${file.name}" exceeds maximum allowed size of 25MB (${sizeMb}MB).`,
      fileSizeBytes: file.size,
    };
  }

  const mimeType = file.type.toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return {
      valid: false,
      error: `File "${file.name}" has an unsupported format (${mimeType || 'unknown'}). Allowed: JPEG, PNG, WebP, GIF, AVIF, SVG.`,
      fileSizeBytes: file.size,
    };
  }

  // SVGs are text/xml; skip raster pixel decoding
  if (mimeType === 'image/svg+xml') {
    return {
      valid: true,
      mimeType,
      fileSizeBytes: file.size,
      width: 0,
      height: 0,
    };
  }

  // Verify raster image can be decoded properly
  try {
    const dimensions = await getImageDimensions(file);
    if (dimensions.width <= 0 || dimensions.height <= 0) {
      return {
        valid: false,
        error: `File "${file.name}" has invalid dimensions (${dimensions.width}x${dimensions.height}).`,
        fileSizeBytes: file.size,
      };
    }

    return {
      valid: true,
      mimeType,
      fileSizeBytes: file.size,
      width: dimensions.width,
      height: dimensions.height,
    };
  } catch (err: any) {
    return {
      valid: false,
      error: `File "${file.name}" appears corrupt or could not be decoded: ${err?.message || 'Decode failure'}`,
      fileSizeBytes: file.size,
    };
  }
}

/**
 * Decodes an image file to extract natural width and height.
 */
function getImageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    // If createImageBitmap is available, use it for fast off-thread decoding
    if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
      createImageBitmap(file)
        .then((bitmap) => {
          const { width, height } = bitmap;
          bitmap.close();
          resolve({ width, height });
        })
        .catch(() => {
          // Fall back to Image element
          loadViaImageTag(file, resolve, reject);
        });
    } else if (typeof window !== 'undefined') {
      loadViaImageTag(file, resolve, reject);
    } else {
      resolve({ width: 1920, height: 1080 });
    }
  });
}

function loadViaImageTag(
  file: File,
  resolve: (dims: { width: number; height: number }) => void,
  reject: (reason: Error) => void
) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    resolve({ width: img.naturalWidth, height: img.naturalHeight });
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    reject(new Error('Image decoding failed. File may be truncated or corrupt.'));
  };
  img.src = url;
}

/**
 * Optimizes an image for web delivery:
 * 1. Resizes down to maxWidth / maxHeight preserving aspect ratio.
 * 2. Draws to Canvas, stripping unneeded metadata (EXIF).
 * 3. Encodes to WebP (or preserves GIF/SVG).
 * 4. Yields smaller optimized File or preserves original if already smaller.
 */
export async function optimizeImageForWeb(
  file: File,
  options: ImageOptimizationOptions = {}
): Promise<ImageOptimizationResult> {
  const {
    maxWidth = 2560,
    maxHeight = 2560,
    quality = 0.85,
    convertToWebP = true,
  } = options;

  const originalSizeBytes = file.size;

  // Pass-through for SVGs and animated GIFs
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
    return {
      file,
      width: 0,
      height: 0,
      mimeType: file.type,
      originalSizeBytes,
      optimizedSizeBytes: originalSizeBytes,
      compressionRatio: 1,
      wasOptimized: false,
    };
  }

  // Decode image element
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const element = new Image();
    element.onload = () => {
      URL.revokeObjectURL(url);
      resolve(element);
    };
    element.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Failed to decode image "${file.name}" for optimization.`));
    };
    element.src = url;
  });

  const origWidth = img.naturalWidth || img.width;
  const origHeight = img.naturalHeight || img.height;

  // Calculate target dimensions
  let targetWidth = origWidth;
  let targetHeight = origHeight;

  if (targetWidth > maxWidth || targetHeight > maxHeight) {
    const widthRatio = maxWidth / targetWidth;
    const heightRatio = maxHeight / targetHeight;
    const bestRatio = Math.min(widthRatio, heightRatio);

    targetWidth = Math.round(targetWidth * bestRatio);
    targetHeight = Math.round(targetHeight * bestRatio);
  }

  // Draw to offscreen canvas
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { alpha: true });

  const computeLuminance = (): number | undefined => {
    try {
      const sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = 32;
      sampleCanvas.height = 32;
      const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
      if (!sampleCtx) return undefined;
      sampleCtx.drawImage(img, 0, 0, 32, 32);
      const data = sampleCtx.getImageData(0, 0, 32, 32).data;
      let total = 0;
      const pixels = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        const lum = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
        total += lum;
      }
      return pixels > 0 ? Number((total / pixels).toFixed(3)) : undefined;
    } catch {
      return undefined;
    }
  };

  const luminance = computeLuminance();

  if (!ctx) {
    return {
      file,
      width: origWidth,
      height: origHeight,
      mimeType: file.type,
      originalSizeBytes,
      optimizedSizeBytes: originalSizeBytes,
      compressionRatio: 1,
      wasOptimized: false,
      luminance,
    };
  }

  // Use high-quality image smoothing
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  // Determine output format
  const outputMimeType = convertToWebP ? 'image/webp' : file.type;

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), outputMimeType, quality);
  });

  if (!blob) {
    return {
      file,
      width: origWidth,
      height: origHeight,
      mimeType: file.type,
      originalSizeBytes,
      optimizedSizeBytes: originalSizeBytes,
      compressionRatio: 1,
      wasOptimized: false,
      luminance,
    };
  }

  // If the optimized blob is larger than original and dimensions didn't shrink, keep original
  if (blob.size >= originalSizeBytes && targetWidth === origWidth && targetHeight === origHeight) {
    return {
      file,
      width: origWidth,
      height: origHeight,
      mimeType: file.type,
      originalSizeBytes,
      optimizedSizeBytes: originalSizeBytes,
      compressionRatio: 1,
      wasOptimized: false,
      luminance,
    };
  }

  // Construct new file name with matching extension
  let newName = file.name;
  if (convertToWebP && !newName.toLowerCase().endsWith('.webp')) {
    const dotIdx = newName.lastIndexOf('.');
    const baseName = dotIdx > 0 ? newName.substring(0, dotIdx) : newName;
    newName = `${baseName}.webp`;
  }

  const optimizedFile = new File([blob], newName, {
    type: outputMimeType,
    lastModified: Date.now(),
  });

  const optimizedSizeBytes = optimizedFile.size;
  const compressionRatio = Number((originalSizeBytes / (optimizedSizeBytes || 1)).toFixed(2));

  return {
    file: optimizedFile,
    width: targetWidth,
    height: targetHeight,
    mimeType: outputMimeType,
    originalSizeBytes,
    optimizedSizeBytes,
    compressionRatio,
    wasOptimized: true,
    luminance,
  };
}
