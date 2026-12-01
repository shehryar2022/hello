export const ALLOWED_AVATAR_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_AVATAR_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_AVATAR_BYTES = 102_400; // 100 KiB raw binary ceiling
export const MAX_AVATAR_DATA_URL_LENGTH = 100_000; // <= 100,000 chars (~74 KB binary) matching firestore.rules
export const AVATAR_OUTPUT_SIZE = 256;
export const MAX_NORMALIZED_AVATAR_DIM = 1600;

export type ExifOrientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface AvatarCropTransform {
  zoom: number;
  offsetX: number; // -1 .. 1 normalized pan offset
  offsetY: number; // -1 .. 1 normalized pan offset
  rotation?: number; // Always normalized to 0 degrees
}

interface ParsedExifOrientationMatch {
  orientation: ExifOrientation;
  valuePos: number;
  valueByteLen: 1 | 2 | 4;
  littleEndian: boolean;
  pngChunkStart?: number;
  pngChunkEnd?: number;
}

function isAsciiAt(bytes: Uint8Array, pos: number, expected: string): boolean {
  if (pos < 0 || pos + expected.length > bytes.length) return false;
  for (let i = 0; i < expected.length; i += 1) {
    if (bytes[pos + i] !== expected.charCodeAt(i)) return false;
  }
  return true;
}

function parseTiffOrientation(
  bytes: Uint8Array,
  tiffStart: number,
  limit: number,
): ParsedExifOrientationMatch | null {
  const safeLimit = Math.min(bytes.length, limit);
  if (tiffStart < 0 || tiffStart + 8 > safeLimit) return null;

  let littleEndian: boolean;
  if (bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49) {
    littleEndian = true;
  } else if (bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d) {
    littleEndian = false;
  } else {
    return null;
  }

  const readU16 = (pos: number): number => {
    if (pos < tiffStart || pos + 2 > safeLimit) return -1;
    return littleEndian
      ? bytes[pos] | (bytes[pos + 1] << 8)
      : (bytes[pos] << 8) | bytes[pos + 1];
  };
  const readU32 = (pos: number): number => {
    if (pos < tiffStart || pos + 4 > safeLimit) return -1;
    return littleEndian
      ? (bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16) | (bytes[pos + 3] << 24)) >>> 0
      : ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
  };

  if (readU16(tiffStart + 2) !== 0x002a) return null;
  const ifdOffset = readU32(tiffStart + 4);
  if (ifdOffset < 8) return null;
  const ifdStart = tiffStart + ifdOffset;
  if (ifdStart < tiffStart || ifdStart + 2 > safeLimit) return null;

  const entryCount = Math.min(Math.max(0, readU16(ifdStart)), 512);
  for (let i = 0; i < entryCount; i += 1) {
    const entryPos = ifdStart + 2 + i * 12;
    if (entryPos + 12 > safeLimit) break;
    const tag = readU16(entryPos);
    if (tag !== 0x0112) continue;

    const fieldType = readU16(entryPos + 2);
    const count = readU32(entryPos + 4);
    if (count !== 1) return null;

    let val = -1;
    let valueByteLen: 1 | 2 | 4 = 2;
    if (fieldType === 3) {
      val = readU16(entryPos + 8);
      valueByteLen = 2;
    } else if (fieldType === 4) {
      val = readU32(entryPos + 8);
      valueByteLen = 4;
    } else if (fieldType === 1) {
      val = bytes[entryPos + 8];
      valueByteLen = 1;
    }

    if (val >= 1 && val <= 8) {
      return {
        orientation: val as ExifOrientation,
        valuePos: entryPos + 8,
        valueByteLen,
        littleEndian,
      };
    }
    return null;
  }

  return null;
}

function findExifOrientationMatch(bytes: Uint8Array): ParsedExifOrientationMatch | null {
  if (!bytes || bytes.length < 12) return null;

  // 1. JPEG: FFD8 ... FFE1 "Exif\0\0" TIFF
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let pos = 2;
    while (pos < bytes.length) {
      if (bytes[pos] !== 0xff) break;
      while (pos < bytes.length && bytes[pos] === 0xff) pos += 1;
      if (pos >= bytes.length) break;
      const marker = bytes[pos++];
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (pos + 2 > bytes.length) break;
      const segLen = (bytes[pos] << 8) | bytes[pos + 1];
      if (segLen < 2) break;
      const payloadStart = pos + 2;
      const segEnd = Math.min(bytes.length, pos + segLen);
      if (marker === 0xe1 && payloadStart + 6 <= segEnd && isAsciiAt(bytes, payloadStart, 'Exif\0\0')) {
        const match = parseTiffOrientation(bytes, payloadStart + 6, segEnd);
        if (match && match.orientation !== 1) return match;
        if (match) return match;
      }
      pos = segEnd;
    }
    return null;
  }

  // 2. WEBP: "RIFF" <len> "WEBP" chunks ("EXIF")
  if (isAsciiAt(bytes, 0, 'RIFF') && isAsciiAt(bytes, 8, 'WEBP')) {
    let pos = 12;
    while (pos + 8 <= bytes.length) {
      const isExifChunk = isAsciiAt(bytes, pos, 'EXIF');
      const chunkSize =
        (bytes[pos + 4] | (bytes[pos + 5] << 8) | (bytes[pos + 6] << 16) | (bytes[pos + 7] << 24)) >>> 0;
      const dataStart = pos + 8;
      const dataEnd = Math.min(bytes.length, dataStart + chunkSize);
      if (isExifChunk) {
        const tiffStart = isAsciiAt(bytes, dataStart, 'Exif\0\0') ? dataStart + 6 : dataStart;
        const match = parseTiffOrientation(bytes, tiffStart, dataEnd);
        if (match) return match;
      }
      if (chunkSize > bytes.length) break;
      pos = dataStart + chunkSize + (chunkSize & 1);
    }
    return null;
  }

  // 3. PNG: 8-byte signature + chunks ("eXIf")
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    let pos = 8;
    while (pos + 12 <= bytes.length) {
      const chunkLen =
        ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
      const isExifChunk = isAsciiAt(bytes, pos + 4, 'eXIf');
      const isEndChunk = isAsciiAt(bytes, pos + 4, 'IEND');
      const dataStart = pos + 8;
      const dataEnd = Math.min(bytes.length, dataStart + chunkLen);
      const chunkEnd = Math.min(bytes.length, dataEnd + 4);
      if (isExifChunk) {
        const tiffStart = isAsciiAt(bytes, dataStart, 'Exif\0\0') ? dataStart + 6 : dataStart;
        const match = parseTiffOrientation(bytes, tiffStart, dataEnd);
        if (match) {
          return {
            ...match,
            pngChunkStart: pos,
            pngChunkEnd: chunkEnd,
          };
        }
      }
      if (isEndChunk || chunkLen > bytes.length) break;
      pos = chunkEnd;
    }
  }

  return null;
}

export function parseExifOrientationFromBytes(bytes: Uint8Array): ExifOrientation {
  return findExifOrientationMatch(bytes)?.orientation ?? 1;
}

export function neutralizeExifOrientationInBytes(bytes: Uint8Array): {
  orientation: ExifOrientation;
  cleanBytes: Uint8Array<ArrayBuffer>;
  neutralized: boolean;
} {
  let cleanBytes = new Uint8Array(bytes.byteLength);
  cleanBytes.set(bytes);
  let orientation: ExifOrientation = 1;
  let neutralized = false;

  for (let pass = 0; pass < 4; pass += 1) {
    const match = findExifOrientationMatch(cleanBytes);
    if (!match) break;
    if (pass === 0) {
      orientation = match.orientation;
    }
    if (match.orientation === 1 && match.pngChunkStart === undefined) {
      break;
    }

    if (match.pngChunkStart !== undefined && match.pngChunkEnd !== undefined) {
      const next = new Uint8Array(cleanBytes.byteLength - (match.pngChunkEnd - match.pngChunkStart));
      next.set(cleanBytes.subarray(0, match.pngChunkStart), 0);
      next.set(cleanBytes.subarray(match.pngChunkEnd), match.pngChunkStart);
      cleanBytes = next;
      neutralized = true;
      continue;
    }

    const pos = match.valuePos;
    if (pos + match.valueByteLen > cleanBytes.length) break;
    if (match.valueByteLen === 1) {
      cleanBytes[pos] = 1;
    } else if (match.valueByteLen === 2) {
      cleanBytes[pos] = match.littleEndian ? 1 : 0;
      cleanBytes[pos + 1] = match.littleEndian ? 0 : 1;
    } else {
      if (match.littleEndian) {
        cleanBytes[pos] = 1;
        cleanBytes[pos + 1] = 0;
        cleanBytes[pos + 2] = 0;
        cleanBytes[pos + 3] = 0;
      } else {
        cleanBytes[pos] = 0;
        cleanBytes[pos + 1] = 0;
        cleanBytes[pos + 2] = 0;
        cleanBytes[pos + 3] = 1;
      }
    }
    neutralized = true;
  }

  return { orientation, cleanBytes, neutralized };
}

export function getNormalizedDimensions(
  srcWidth: number,
  srcHeight: number,
  orientation: ExifOrientation,
  maxDim = MAX_NORMALIZED_AVATAR_DIM,
): { width: number; height: number; scale: number } {
  const safeW = Math.max(1, Math.round(srcWidth || 1));
  const safeH = Math.max(1, Math.round(srcHeight || 1));
  const swapped = orientation >= 5 && orientation <= 8;
  const orientedW = swapped ? safeH : safeW;
  const orientedH = swapped ? safeW : safeH;
  const largest = Math.max(orientedW, orientedH);
  const scale = largest > maxDim ? maxDim / largest : 1;
  return {
    width: Math.max(1, Math.round(orientedW * scale)),
    height: Math.max(1, Math.round(orientedH * scale)),
    scale,
  };
}

export function getExifOrientationTransformMatrix(
  orientation: ExifOrientation,
  srcWidth: number,
  srcHeight: number,
  scale = 1,
): [number, number, number, number, number, number] {
  const w = Math.max(1, srcWidth);
  const h = Math.max(1, srcHeight);
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  switch (orientation) {
    case 2:
      return [-s, 0, 0, s, w * s, 0];
    case 3:
      return [-s, 0, 0, -s, w * s, h * s];
    case 4:
      return [s, 0, 0, -s, 0, h * s];
    case 5:
      return [0, s, s, 0, 0, 0];
    case 6:
      return [0, s, -s, 0, h * s, 0];
    case 7:
      return [0, -s, -s, 0, h * s, w * s];
    case 8:
      return [0, -s, s, 0, 0, w * s];
    case 1:
    default:
      return [s, 0, 0, s, 0, 0];
  }
}

function loadHtmlImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Selected file could not be decoded as an image.'));
    img.src = url;
  });
}

export async function normalizeAvatarFileToDataUrl(file: Blob): Promise<{
  dataUrl: string;
  width: number;
  height: number;
  orientation: ExifOrientation;
}> {
  const buf = await file.arrayBuffer();
  const rawBytes = new Uint8Array(buf);
  const { orientation, cleanBytes } = neutralizeExifOrientationInBytes(rawBytes);
  const mime = /^image\/(jpeg|png|webp)$/i.test(file.type || '')
    ? file.type.toLowerCase()
    : 'image/jpeg';
  const cleanBlob = new Blob([cleanBytes], { type: mime });

  let bitmap: ImageBitmap | null = null;
  let fallbackImg: HTMLImageElement | null = null;
  let objectUrl: string | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(cleanBlob, { imageOrientation: 'none' });
      } catch {
        bitmap = null;
      }
    }

    let source: CanvasImageSource;
    let rawW: number;
    let rawH: number;
    if (bitmap) {
      source = bitmap;
      rawW = Math.max(1, bitmap.width || 1);
      rawH = Math.max(1, bitmap.height || 1);
    } else {
      objectUrl = URL.createObjectURL(cleanBlob);
      fallbackImg = await loadHtmlImageFromUrl(objectUrl);
      source = fallbackImg;
      rawW = Math.max(1, fallbackImg.naturalWidth || fallbackImg.width || 1);
      rawH = Math.max(1, fallbackImg.naturalHeight || fallbackImg.height || 1);
    }

    const { width: outW, height: outH, scale } = getNormalizedDimensions(rawW, rawH, orientation);
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const [a, b, c, d, e, f] = getExifOrientationTransformMatrix(orientation, rawW, rawH, scale);
    ctx.setTransform(a, b, c, d, e, f);
    ctx.drawImage(source, 0, 0, rawW, rawH);

    // Export an EXIF-free raster data URL so browser <img> and Canvas always render upright at 0 deg
    let dataUrl = '';
    if (mime === 'image/png') {
      dataUrl = canvas.toDataURL('image/png');
    } else {
      const webpUrl = canvas.toDataURL('image/webp', 0.94);
      dataUrl = webpUrl.startsWith('data:image/webp')
        ? webpUrl
        : canvas.toDataURL('image/png');
    }
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      throw new Error('Unable to encode normalized profile photo.');
    }

    return { dataUrl, width: outW, height: outH, orientation };
  } finally {
    if (bitmap) {
      try {
        bitmap.close();
      } catch {
        // Ignore cleanup errors
      }
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export function normalizeUidKey(uid: string | null | undefined): string {
  const clean = String(uid || 'offline').trim();
  return /^[A-Za-z0-9_-]{1,128}$/.test(clean) ? clean : 'offline';
}

const ALLOWED_AVATAR_EXTENSION_RE = /\.(jpe?g|png|webp)$/i;

export function validateAvatarFile(file: { type?: string; size?: number; name?: string } | null | undefined): {
  ok: boolean;
  reason?: string;
} {
  if (!file) return { ok: false, reason: 'Please choose an image file.' };
  const type = String(file.type || '').trim().toLowerCase();
  const name = String(file.name || '').trim();
  const normalizedType = type === 'image/jpg' ? 'image/jpeg' : type;
  const isAllowedMime = (ALLOWED_AVATAR_MIME_TYPES as readonly string[]).includes(normalizedType);
  const isAllowedByExtension = (!normalizedType || normalizedType === 'application/octet-stream') && ALLOWED_AVATAR_EXTENSION_RE.test(name);
  if (!isAllowedMime && !isAllowedByExtension) {
    return { ok: false, reason: 'Unsupported file format. Please upload a JPG, PNG, or WEBP image.' };
  }
  const size = Number(file.size || 0);
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, reason: 'Selected image file is empty.' };
  }
  if (size > MAX_AVATAR_FILE_BYTES) {
    return { ok: false, reason: 'Image exceeds 5 MB limit. Please pick a smaller photo.' };
  }
  return { ok: true };
}

export function getDataUrlByteLength(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return 0;
  const b64 = dataUrl.slice(comma + 1).trim();
  if (!b64) return 0;
  let padding = 0;
  if (b64.endsWith('==')) padding = 2;
  else if (b64.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export function getDataUrlMimeType(dataUrl: string): 'image/webp' | 'image/jpeg' | 'image/png' | null {
  const m = /^data:(image\/(?:webp|jpeg|png));base64,/i.exec(dataUrl.trim());
  return m ? (m[1].toLowerCase() as 'image/webp' | 'image/jpeg' | 'image/png') : null;
}

export function validateAvatarDataUrl(dataUrl: unknown): { ok: boolean; reason?: string } {
  if (typeof dataUrl !== 'string') {
    return { ok: false, reason: 'Invalid image payload.' };
  }
  const trimmed = dataUrl.trim();
  if (!/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return { ok: false, reason: 'Profile photo must be a valid encoded JPG, PNG, or WEBP image.' };
  }
  if (trimmed.length > MAX_AVATAR_DATA_URL_LENGTH || getDataUrlByteLength(trimmed) > MAX_AVATAR_BYTES) {
    return { ok: false, reason: 'Compressed photo is too large (> 100 KB). Please zoom cleanly and try again.' };
  }
  return { ok: true };
}

export function validateFirestoreAvatarDataUrl(dataUrl: unknown): {
  ok: boolean;
  reason?: string;
  mimeType?: 'image/webp' | 'image/jpeg';
  bytes?: number;
} {
  const baseCheck = validateAvatarDataUrl(dataUrl);
  if (!baseCheck.ok) return baseCheck;
  const trimmed = (dataUrl as string).trim();
  const mime = getDataUrlMimeType(trimmed);
  if (mime !== 'image/webp' && mime !== 'image/jpeg') {
    return { ok: false, reason: 'Firestore avatars require compressed WEBP or JPEG format.' };
  }
  const bytes = getDataUrlByteLength(trimmed);
  if (bytes <= 0 || bytes > MAX_AVATAR_BYTES) {
    return { ok: false, reason: 'Compressed photo is outside the allowed 1 B – 100 KB size range.' };
  }
  return { ok: true, mimeType: mime, bytes };
}

export function clampCropTransform(crop: AvatarCropTransform): AvatarCropTransform {
  const zoom = Number.isFinite(crop.zoom) ? Math.min(3, Math.max(1, crop.zoom)) : 1;
  const maxOffset = Math.max(0.15, (zoom - 1) * 0.65 + 0.35);
  const offsetX = Number.isFinite(crop.offsetX) ? Math.min(maxOffset, Math.max(-maxOffset, crop.offsetX)) : 0;
  const offsetY = Number.isFinite(crop.offsetY) ? Math.min(maxOffset, Math.max(-maxOffset, crop.offsetY)) : 0;
  return { zoom, offsetX, offsetY, rotation: 0 };
}

export function computeAvatarStageSize(viewportWidth: number, viewportHeight: number): number {
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1024;
  const safeH = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 768;
  const byWidth = Math.floor(safeW - 96);
  const byHeight = Math.floor(safeH * 0.34);
  return Math.max(156, Math.min(216, byWidth, byHeight));
}

export function computeUploadProgressPct(bytesTransferred: number, totalBytes: number): number | null {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return null;
  if (!Number.isFinite(bytesTransferred) || bytesTransferred < 0) return 0;
  return Math.min(100, Math.max(0, Math.round((bytesTransferred / totalBytes) * 100)));
}

export function renderCroppedAvatarDataUrl(
  img: CanvasImageSource & { width: number; height: number },
  rawCrop: AvatarCropTransform,
  size = AVATAR_OUTPUT_SIZE,
): string {
  const crop = clampCropTransform(rawCrop);
  const drawAtSize = (targetSize: number): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, targetSize, targetSize);
    ctx.save();
    ctx.beginPath();
    ctx.arc(targetSize / 2, targetSize / 2, targetSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    const iw = Math.max(1, img.width || 1);
    const ih = Math.max(1, img.height || 1);
    const baseScale = Math.max(targetSize / iw, targetSize / ih);
    const drawW = iw * baseScale * crop.zoom;
    const drawH = ih * baseScale * crop.zoom;
    const dx = (targetSize - drawW) / 2 + crop.offsetX * (targetSize * 0.48);
    const dy = (targetSize - drawH) / 2 + crop.offsetY * (targetSize * 0.48);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
    return canvas;
  };

  // Target <= 96,000 data URL chars (~72 KB binary) so Firestore document stays well under 100 KB max
  const SAFE_TARGET_DATA_URL_LEN = Math.min(96_000, MAX_AVATAR_DATA_URL_LENGTH);
  const candidateSizes = Array.from(
    new Set([size, 224, 192, 160, 128].filter((s) => s > 0 && s <= Math.max(size, 128))),
  );

  // 1. Prefer WebP across progressively tighter quality & dimension steps
  let webpSupported = false;
  for (const dim of candidateSizes) {
    const canvas = drawAtSize(dim);
    for (const q of [0.86, 0.76, 0.66, 0.56, 0.46]) {
      const encoded = canvas.toDataURL('image/webp', q);
      if (!encoded.startsWith('data:image/webp')) {
        webpSupported = false;
        break;
      }
      webpSupported = true;
      if (encoded.length <= SAFE_TARGET_DATA_URL_LEN && getDataUrlByteLength(encoded) <= MAX_AVATAR_BYTES) {
        return encoded;
      }
    }
    if (!webpSupported) break;
  }

  // 2. Fallback to JPEG only if Canvas WebP encoding is unavailable or ultra-dense
  for (const dim of candidateSizes) {
    const canvas = drawAtSize(dim);
    for (const q of [0.82, 0.7, 0.58, 0.46]) {
      const encoded = canvas.toDataURL('image/jpeg', q);
      if (
        encoded.startsWith('data:image/jpeg') &&
        encoded.length <= SAFE_TARGET_DATA_URL_LEN &&
        getDataUrlByteLength(encoded) <= MAX_AVATAR_BYTES
      ) {
        return encoded;
      }
    }
  }

  const tiny = drawAtSize(96);
  const tinyWebp = tiny.toDataURL('image/webp', 0.52);
  if (tinyWebp.startsWith('data:image/webp') && tinyWebp.length <= MAX_AVATAR_DATA_URL_LENGTH) {
    return tinyWebp;
  }
  return tiny.toDataURL('image/jpeg', 0.5);
}

export async function renderCroppedAvatarBlob(
  img: CanvasImageSource & { width: number; height: number },
  rawCrop: AvatarCropTransform,
  size = AVATAR_OUTPUT_SIZE,
): Promise<{
  blob: Blob;
  dataUrl: string;
  contentType: 'image/webp' | 'image/jpeg';
  ext: 'webp' | 'jpeg';
  bytes: number;
}> {
  const dataUrl = renderCroppedAvatarDataUrl(img, rawCrop, size);
  const mime = getDataUrlMimeType(dataUrl) === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const byteArr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) byteArr[i] = bin.charCodeAt(i);
  const bytes = byteArr.byteLength;
  return {
    blob: new Blob([byteArr], { type: mime }),
    dataUrl,
    contentType: mime,
    ext: mime === 'image/webp' ? 'webp' : 'jpeg',
    bytes,
  };
}

// ==================== PERSISTENCE (IndexedDB + Firestore Bridge + Memory Cache) ====================

const DB_NAME = 'cet_media_store';
const STORE_NAME = 'avatars';
const AVATAR_EVENT = 'cet-avatar-updated';

const NULL_CACHE_TTL_MS = 15_000;
const REMOTE_CACHE_TTL_MS = 300_000;

type AvatarCacheSource = 'live' | 'hint';

interface CacheEntry {
  value: string | null;
  ver: number;
  cachedAt: number;
  source?: AvatarCacheSource;
}

interface StoredIdbAvatar {
  dataUrl: string;
  ver: number;
  updatedAt: number;
}

export interface PlayerAvatarMeta {
  url: string;
  ver: number;
}

export interface LoadAvatarOptions {
  authoritative?: boolean;
  forceRefresh?: boolean;
  avatarVer?: number;
}

interface AvatarCloudBridge {
  getAuthToken?: () => Promise<string | null>;
  fetchCloudAvatar?: (uid: string) => Promise<{ url: string; ver: number } | null>;
  fetchCloudAvatarUrl?: (uid: string) => Promise<string | null>;
}

const memoryCache = new Map<string, CacheEntry>();
const playerAvatarMeta = new Map<string, PlayerAvatarMeta>();
const inflightLoads = new Map<string, Promise<string | null>>();
let avatarCloudBridge: AvatarCloudBridge = {};

export function registerAvatarCloudBridge(bridge: AvatarCloudBridge): void {
  avatarCloudBridge = { ...avatarCloudBridge, ...bridge };
}

export function syncPlayerAvatarMeta(
  uid: string | null | undefined,
  avatarUrl?: string | null,
  avatarVer?: number | null,
): void {
  const key = normalizeUidKey(uid);
  if (key === 'offline') return;
  if (avatarUrl === undefined && avatarVer === undefined) return;
  const prev = playerAvatarMeta.get(key) ?? { url: '', ver: 0 };
  const nextUrl = avatarUrl !== undefined ? String(avatarUrl || '').trim() : prev.url;
  const nextVer =
    typeof avatarVer === 'number' && Number.isFinite(avatarVer) && avatarVer >= 0
      ? Math.floor(avatarVer)
      : prev.ver;
  playerAvatarMeta.set(key, { url: nextUrl, ver: nextVer });
}

export function getKnownPlayerAvatarMeta(uid: string | null | undefined): PlayerAvatarMeta | null {
  const key = normalizeUidKey(uid);
  return playerAvatarMeta.get(key) ?? null;
}

export function getCachedPlayerAvatar(uid: string | null | undefined): string | null {
  const key = normalizeUidKey(uid);
  const cached = memoryCache.get(key);
  return cached?.value ?? null;
}

export function getCachedPlayerAvatarSource(uid: string | null | undefined): AvatarCacheSource | null {
  const key = normalizeUidKey(uid);
  return memoryCache.get(key)?.source ?? null;
}

export function invalidatePlayerAvatar(uid: string | null | undefined, clearDisk = true): void {
  const key = normalizeUidKey(uid);
  memoryCache.set(key, { value: null, ver: 0, cachedAt: Date.now(), source: 'live' });
  playerAvatarMeta.set(key, { url: '', ver: 0 });
  if (clearDisk) {
    void idbSetAvatarRecord(key, null, 0);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AVATAR_EVENT, { detail: { uid: key, dataUrl: null, ver: 0 } }));
  }
}

export function clearInMemoryAvatarCache(): void {
  memoryCache.clear();
  playerAvatarMeta.clear();
  inflightLoads.clear();
}

export function isAcceptableAvatarUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/')) {
    return validateAvatarDataUrl(trimmed).ok;
  }
  return trimmed.length <= 1024 && /^(\/api\/profile\/avatar\/[A-Za-z0-9_.-]+|https:\/\/[^\s"'<>]+)$/.test(trimmed);
}

function openAvatarDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB error'));
  });
}

async function idbGetAvatarRecord(uidKey: string): Promise<StoredIdbAvatar | null> {
  try {
    const db = await openAvatarDb();
    return await new Promise<StoredIdbAvatar | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(uidKey);
      req.onsuccess = () => {
        const res = req.result;
        if (typeof res === 'string') {
          resolve({ dataUrl: res, ver: 0, updatedAt: 0 });
          return;
        }
        if (res && typeof res === 'object' && typeof (res as StoredIdbAvatar).dataUrl === 'string') {
          const rec = res as StoredIdbAvatar;
          resolve({
            dataUrl: rec.dataUrl,
            ver: Number.isFinite(rec.ver) ? rec.ver : 0,
            updatedAt: Number.isFinite(rec.updatedAt) ? rec.updatedAt : 0,
          });
          return;
        }
        resolve(null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbSetAvatarRecord(uidKey: string, dataUrl: string | null, ver = 0): Promise<void> {
  try {
    const db = await openAvatarDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (dataUrl === null) {
        store.delete(uidKey);
      } else {
        const record: StoredIdbAvatar = {
          dataUrl,
          ver: Number.isFinite(ver) && ver > 0 ? Math.floor(ver) : 0,
          updatedAt: Date.now(),
        };
        store.put(record, uidKey);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage restriction in incognito/sandbox
  }
}

export function emitAvatarChange(uidKey: string, dataUrl: string | null, ver = 0): void {
  const key = normalizeUidKey(uidKey);
  const safeVer = dataUrl && Number.isFinite(ver) && ver > 0 ? Math.floor(ver) : 0;
  memoryCache.set(key, { value: dataUrl, ver: safeVer, cachedAt: Date.now(), source: 'live' });
  if (key !== 'offline') {
    const urlForMeta = dataUrl && dataUrl.startsWith('https://') ? dataUrl : '';
    playerAvatarMeta.set(key, { url: urlForMeta, ver: safeVer });
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AVATAR_EVENT, { detail: { uid: key, dataUrl, ver: safeVer } }));
  }
}

export function subscribeAvatarUpdates(
  uid: string | null | undefined,
  listener: (dataUrl: string | null) => void,
): () => void {
  const key = normalizeUidKey(uid);
  if (typeof window === 'undefined') return () => undefined;
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<{ uid: string; dataUrl: string | null; ver?: number }>;
    if (custom.detail?.uid === key) {
      listener(custom.detail.dataUrl);
    }
  };
  window.addEventListener(AVATAR_EVENT, handler);
  return () => window.removeEventListener(AVATAR_EVENT, handler);
}

export async function loadPlayerAvatar(
  uid: string | null | undefined,
  knownAvatarUrl?: string | null,
  options?: LoadAvatarOptions,
): Promise<string | null> {
  const key = normalizeUidKey(uid);
  const authoritative = options?.authoritative !== false;
  const forceRefresh = Boolean(options?.forceRefresh);
  const existingEntry = memoryCache.get(key);
  const knownMeta = playerAvatarMeta.get(key);
  const effectiveVer =
    typeof options?.avatarVer === 'number' && Number.isFinite(options.avatarVer) && options.avatarVer >= 0
      ? Math.floor(options.avatarVer)
      : knownMeta?.ver ?? 0;

  if (authoritative && key !== 'offline' && (knownAvatarUrl !== undefined || options?.avatarVer !== undefined)) {
    syncPlayerAvatarMeta(key, knownAvatarUrl, options?.avatarVer);
  }

  const isKnownCleared = knownAvatarUrl === '';

  // Explicitly cleared avatar (only when neither avatarUrl nor avatarVer > 0 is active)
  if (isKnownCleared && effectiveVer <= 0) {
    if (!authoritative && existingEntry?.source === 'live') {
      return existingEntry.value ?? null;
    }
    const prev = existingEntry?.value ?? null;
    memoryCache.set(key, {
      value: null,
      ver: 0,
      cachedAt: Date.now(),
      source: authoritative ? 'live' : 'hint',
    });
    if (authoritative && key !== 'offline') {
      void idbSetAvatarRecord(key, null, 0);
    }
    if (authoritative && prev !== null && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AVATAR_EVENT, { detail: { uid: key, dataUrl: null, ver: 0 } }));
    }
    return null;
  }

  // Legacy/external HTTPS URL path (or direct data URL explicitly passed)
  if (isAcceptableAvatarUrl(knownAvatarUrl)) {
    const clean = knownAvatarUrl.trim();
    if (!authoritative && existingEntry?.source === 'live') {
      return existingEntry.value ?? null;
    }
    const prev = existingEntry?.value ?? null;
    memoryCache.set(key, {
      value: clean,
      ver: effectiveVer,
      cachedAt: Date.now(),
      source: authoritative ? 'live' : 'hint',
    });
    if (authoritative && key !== 'offline' && prev !== clean) {
      void idbSetAvatarRecord(key, clean, effectiveVer);
    }
    if (authoritative && prev !== clean && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AVATAR_EVENT, { detail: { uid: key, dataUrl: clean, ver: effectiveVer } }));
    }
    return clean;
  }

  const cached = memoryCache.get(key);
  if (effectiveVer > 0) {
    if (!forceRefresh && cached && cached.value !== null && cached.ver === effectiveVer) {
      return cached.value;
    }
  } else if (!forceRefresh && cached && (key === 'offline' || cached.source === 'live')) {
    if (cached.value !== null) {
      if (key === 'offline' || Date.now() - cached.cachedAt < REMOTE_CACHE_TTL_MS) {
        return cached.value;
      }
    } else if (Date.now() - cached.cachedAt < NULL_CACHE_TTL_MS) {
      return null;
    }
  }

  const existing = inflightLoads.get(key);
  if (existing) return existing;

  const task = (async () => {
    const setLiveAndNotify = (nextVal: string | null, nextVer = 0) => {
      const prevVal = memoryCache.get(key)?.value ?? null;
      memoryCache.set(key, {
        value: nextVal,
        ver: nextVal ? nextVer : 0,
        cachedAt: Date.now(),
        source: 'live',
      });
      if (nextVal !== prevVal && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(AVATAR_EVENT, {
            detail: { uid: key, dataUrl: nextVal, ver: nextVal ? nextVer : 0 },
          }),
        );
      }
      return nextVal;
    };

    if (key === 'offline') {
      const local = await idbGetAvatarRecord(key);
      if (local && isAcceptableAvatarUrl(local.dataUrl)) {
        return setLiveAndNotify(local.dataUrl.trim(), local.ver);
      }
      return setLiveAndNotify(null, 0);
    }

    // Check IndexedDB version match before spending any Firestore read
    if (!forceRefresh) {
      const local = await idbGetAvatarRecord(key);
      if (
        local &&
        isAcceptableAvatarUrl(local.dataUrl) &&
        effectiveVer > 0 &&
        local.ver === effectiveVer
      ) {
        return setLiveAndNotify(local.dataUrl.trim(), effectiveVer);
      }
    }

    // Fetch from dedicated /avatars/{uid} (or fallback players/{uid}.avatarUrl) only on cache miss/version bump
    if (avatarCloudBridge.fetchCloudAvatar) {
      try {
        const fetched = await avatarCloudBridge.fetchCloudAvatar(key);
        if (fetched && isAcceptableAvatarUrl(fetched.url)) {
          const cleanUrl = fetched.url.trim();
          const finalVer = fetched.ver > 0 ? fetched.ver : effectiveVer;
          void idbSetAvatarRecord(key, cleanUrl, finalVer);
          return setLiveAndNotify(cleanUrl, finalVer);
        }
        void idbSetAvatarRecord(key, null, 0);
        return setLiveAndNotify(null, 0);
      } catch {
        // Fallback to local cache when network read fails
      }
    } else if (avatarCloudBridge.fetchCloudAvatarUrl) {
      try {
        const cloudUrl = await avatarCloudBridge.fetchCloudAvatarUrl(key);
        if (cloudUrl && isAcceptableAvatarUrl(cloudUrl)) {
          const cleanUrl = cloudUrl.trim();
          void idbSetAvatarRecord(key, cleanUrl, effectiveVer);
          return setLiveAndNotify(cleanUrl, effectiveVer);
        }
        void idbSetAvatarRecord(key, null, 0);
        return setLiveAndNotify(null, 0);
      } catch {
        // Fallback cleanly to local cache when network read fails
      }
    }

    const localFallback = await idbGetAvatarRecord(key);
    if (localFallback && isAcceptableAvatarUrl(localFallback.dataUrl)) {
      return setLiveAndNotify(localFallback.dataUrl.trim(), localFallback.ver || effectiveVer);
    }

    const hintVal = cached?.source === 'hint' ? cached.value : null;
    memoryCache.set(key, {
      value: hintVal,
      ver: hintVal ? cached?.ver ?? 0 : 0,
      cachedAt: Date.now(),
      source: cached?.source,
    });
    return hintVal;
  })().finally(() => {
    inflightLoads.delete(key);
  });

  inflightLoads.set(key, task);
  return task;
}

export async function savePlayerAvatar(
  uid: string | null | undefined,
  dataUrl: string,
  _idToken?: string | null,
  avatarVer?: number,
): Promise<{ ok: boolean; reason?: string; syncedCloud?: boolean }> {
  const clean = typeof dataUrl === 'string' ? dataUrl.trim() : '';
  if (!isAcceptableAvatarUrl(clean)) {
    return { ok: false, reason: 'Unsupported avatar URL or image format.' };
  }
  const isDataUrl = clean.startsWith('data:image/');
  if (isDataUrl) {
    const check = validateAvatarDataUrl(clean);
    if (!check.ok) return { ok: false, reason: check.reason };
  }

  const key = normalizeUidKey(uid);
  const ver =
    typeof avatarVer === 'number' && Number.isFinite(avatarVer) && avatarVer > 0
      ? Math.floor(avatarVer)
      : Date.now();
  await idbSetAvatarRecord(key, clean, ver);
  emitAvatarChange(key, clean, ver);
  return { ok: true, syncedCloud: key !== 'offline' };
}

export async function removePlayerAvatar(
  uid: string | null | undefined,
  _idToken?: string | null,
): Promise<void> {
  const key = normalizeUidKey(uid);
  await idbSetAvatarRecord(key, null, 0);
  invalidatePlayerAvatar(key, false);
}
