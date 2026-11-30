import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { computeUploadProgressPct } from '../services/avatarService';
import { auth, FIREBASE_CONFIG, storage } from './config';

export const MAX_STORAGE_AVATAR_BYTES = 2 * 1024 * 1024;

export function extractOwnedAvatarStoragePath(url: string | null | undefined, uid: string): string | null {
  if (!url || !uid) return null;
  const trimmed = url.trim();
  const prefix = `avatars/${uid}/`;

  if (trimmed.startsWith('gs://')) {
    const slashIdx = trimmed.indexOf('/', 5);
    if (slashIdx <= 5) return null;
    const path = trimmed.slice(slashIdx + 1);
    return path.startsWith(prefix) ? path : null;
  }

  try {
    const parsed = new URL(trimmed);
    const marker = '/o/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx >= 0) {
      const encodedPath = parsed.pathname.slice(idx + marker.length);
      const decoded = decodeURIComponent(encodedPath);
      return decoded.startsWith(prefix) ? decoded : null;
    }
  } catch {
    return null;
  }
  return null;
}

export async function deleteOwnedStorageAvatarByUrl(
  uid: string,
  avatarUrl: string | null | undefined,
): Promise<void> {
  if (!storage || !uid || !avatarUrl) return;
  if (auth?.currentUser?.uid !== uid) return;
  const objectPath = extractOwnedAvatarStoragePath(avatarUrl, uid);
  if (!objectPath) return;
  try {
    await deleteObject(ref(storage, objectPath));
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'storage/object-not-found') return;
  }
}

export async function uploadAvatarBlobToFirebaseStorage(params: {
  uid: string;
  blob: Blob;
  contentType: string;
  ext: 'webp' | 'jpeg' | 'png';
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<{ downloadUrl: string; objectPath: string }> {
  const { uid, blob, contentType, ext, onProgress, signal } = params;
  if (signal?.aborted) {
    throw Object.assign(new Error('Upload cancelled.'), { code: 'storage/canceled', cancelled: true });
  }
  if (!storage || !FIREBASE_CONFIG.storageBucket) {
    throw new Error('Firebase Storage is not configured.');
  }
  if (!auth?.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Authentication session mismatch while uploading profile photo.');
  }
  if (!blob || blob.size <= 0) {
    throw new Error('Processed profile photo is empty.');
  }
  if (blob.size > MAX_STORAGE_AVATAR_BYTES) {
    throw new Error('Cropped profile photo exceeds the 2 MB Storage upload limit.');
  }
  if (!/^image\/(webp|jpeg|png)$/i.test(contentType)) {
    throw new Error('Unsupported avatar image format.');
  }

  const objectPath = `avatars/${uid}/avatar_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const storageRef = ref(storage, objectPath);
  const task = uploadBytesResumable(storageRef, blob, {
    contentType,
    cacheControl: 'public,max-age=31536000,immutable',
  });

  const handleAbort = () => {
    try {
      task.cancel();
    } catch {
      // Ignore cancel errors if task already settled
    }
  };
  signal?.addEventListener('abort', handleAbort, { once: true });

  try {
    await new Promise<void>((resolve, reject) => {
      task.on(
        'state_changed',
        (snap) => {
          const pct = computeUploadProgressPct(snap.bytesTransferred, snap.totalBytes);
          if (pct !== null) {
            onProgress?.(pct);
          }
        },
        (err) => reject(err),
        () => resolve(),
      );
    });

    if (signal?.aborted) {
      await deleteObject(storageRef).catch(() => {});
      throw Object.assign(new Error('Upload cancelled.'), { code: 'storage/canceled', cancelled: true });
    }

    const downloadUrl = await getDownloadURL(storageRef);
    return { downloadUrl, objectPath };
  } finally {
    signal?.removeEventListener('abort', handleAbort);
  }
}
