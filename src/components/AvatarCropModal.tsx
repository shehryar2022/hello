import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  clampCropTransform,
  computeAvatarStageSize,
  normalizeAvatarFileToDataUrl,
  renderCroppedAvatarBlob,
  validateAvatarFile,
  type AvatarCropTransform,
} from '../services/avatarService';
import { CheckCircle2, RefreshCw, Trash2, Upload, X, ZoomIn, ZoomOut } from './GameIcons';
import { DefaultPlayerAvatar } from './PlayerAvatar';

export interface CroppedAvatarPayload {
  dataUrl: string;
  blob: Blob;
  contentType: string;
  ext: 'webp' | 'jpeg';
  bytes: number;
}

export type AvatarUploadStage = 'idle' | 'uploading' | 'saving' | 'removing' | 'success';

interface AvatarCropModalProps {
  open: boolean;
  currentAvatarUrl: string | null;
  username: string;
  onSave: (
    dataUrl: string,
    options?: {
      payload?: CroppedAvatarPayload;
      onProgress?: (pct: number) => void;
      onStageChange?: (stage: 'uploading' | 'saving') => void;
      onAttempt?: (attempt: number, maxAttempts: number) => void;
      signal?: AbortSignal;
    },
  ) => Promise<{ ok: boolean; error?: string; cancelled?: boolean } | void>;
  onRemove: () => Promise<{ ok: boolean; error?: string } | void>;
  onClose: () => void;
}

export const AvatarCropModal: React.FC<AvatarCropModalProps> = ({
  open,
  currentAvatarUrl,
  username,
  onSave,
  onRemove,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const inFlightRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const pickSeqRef = useRef(0);

  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 1, h: 1 });
  const [crop, setCrop] = useState<AvatarCropTransform>({ zoom: 1.05, offsetX: 0, offsetY: 0, rotation: 0 });
  const [error, setError] = useState('');
  const [stage, setStage] = useState<AvatarUploadStage>('idle');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [attemptInfo, setAttemptInfo] = useState<{ attempt: number; maxAttempts: number } | null>(null);
  const [successMsg, setSuccessMsg] = useState('');
  const [stageSize, setStageSize] = useState<number>(() =>
    typeof window !== 'undefined'
      ? computeAvatarStageSize(window.innerWidth, window.innerHeight)
      : 216,
  );

  const busy = stage === 'uploading' || stage === 'saving' || stage === 'removing';

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      pickSeqRef.current += 1;
      clearCloseTimer();
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      inFlightRef.current = false;
      setSourceUrl(null);
      loadedImgRef.current = null;
      setImgSize({ w: 1, h: 1 });
      setCrop({ zoom: 1.05, offsetX: 0, offsetY: 0, rotation: 0 });
      setError('');
      setSuccessMsg('');
      setStage('idle');
      setUploadPct(null);
      setAttemptInfo(null);
      return;
    }

    const updateStageSize = () => {
      setStageSize(computeAvatarStageSize(window.innerWidth, window.innerHeight));
    };
    updateStageSize();
    window.addEventListener('resize', updateStageSize);
    return () => window.removeEventListener('resize', updateStageSize);
  }, [open, clearCloseTimer]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  const handleFilePicked = useCallback(
    async (file: File | undefined) => {
      if (inFlightRef.current) return;
      clearCloseTimer();
      setError('');
      setSuccessMsg('');
      setStage('idle');
      setUploadPct(null);
      setAttemptInfo(null);

      const check = validateAvatarFile(file);
      if (!check.ok) {
        setError(check.reason || 'Invalid image file.');
        return;
      }
      if (!file) return;
      const seq = ++pickSeqRef.current;

      try {
        const normalized = await normalizeAvatarFileToDataUrl(file);
        if (seq !== pickSeqRef.current) return;

        const img = new Image();
        img.onload = () => {
          if (seq !== pickSeqRef.current) return;
          loadedImgRef.current = img;
          const naturalW = Math.max(1, img.naturalWidth || img.width || normalized.width || 1);
          const naturalH = Math.max(1, img.naturalHeight || img.height || normalized.height || 1);
          setImgSize({ w: naturalW, h: naturalH });
          setSourceUrl(normalized.dataUrl);
          setCrop({ zoom: 1.05, offsetX: 0, offsetY: 0, rotation: 0 });
        };
        img.onerror = () => {
          if (seq !== pickSeqRef.current) return;
          setError('Selected file could not be decoded as an image.');
        };
        img.src = normalized.dataUrl;
      } catch (err) {
        if (seq !== pickSeqRef.current) return;
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Unable to process selected image file.',
        );
      }
    },
    [clearCloseTimer],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!sourceUrl || busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      ox: crop.offsetX,
      oy: crop.offsetY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start || busy) return;
    const scaleDenom = Math.max(80, stageSize * 0.48);
    const dx = (e.clientX - start.x) / scaleDenom;
    const dy = (e.clientY - start.y) / scaleDenom;
    setCrop((prev) =>
      clampCropTransform({
        zoom: prev.zoom,
        offsetX: start.ox + dx,
        offsetY: start.oy + dy,
      }),
    );
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
  };

  const handleCancelOrClose = useCallback(() => {
    if (stage === 'saving' || stage === 'removing') {
      return;
    }
    if (stage === 'uploading') {
      abortControllerRef.current?.abort();
      return;
    }
    clearCloseTimer();
    onClose();
  }, [stage, clearCloseTimer, onClose]);

  const handleSave = async () => {
    if (inFlightRef.current || busy) return;
    if (!loadedImgRef.current || !sourceUrl) {
      setError('Choose a photo first before saving.');
      return;
    }

    inFlightRef.current = true;
    clearCloseTimer();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError('');
    setSuccessMsg('');
    setUploadPct(null);
    setAttemptInfo(null);
    setStage('uploading');

    try {
      const payload = await renderCroppedAvatarBlob(loadedImgRef.current, crop, 256);
      if (controller.signal.aborted) {
        setStage('idle');
        setUploadPct(null);
        setAttemptInfo(null);
        return;
      }

      const res = await onSave(payload.dataUrl, {
        payload,
        signal: controller.signal,
        onProgress: (pct) => {
          if (!controller.signal.aborted) {
            setUploadPct(Math.max(0, Math.min(100, Math.round(pct))));
          }
        },
        onStageChange: (nextStage) => {
          if (!controller.signal.aborted) {
            setStage(nextStage);
          }
        },
        onAttempt: (attempt, maxAttempts) => {
          if (!controller.signal.aborted) {
            setAttemptInfo({ attempt, maxAttempts });
          }
        },
      });

      if (res && res.cancelled) {
        setStage('idle');
        setUploadPct(null);
        setAttemptInfo(null);
        onClose();
        return;
      }

      if (res && res.ok === false) {
        setStage('idle');
        setUploadPct(null);
        setAttemptInfo(null);
        setError(res.error || 'Could not save profile photo.');
        return;
      }

      setStage('success');
      setUploadPct(null);
      setAttemptInfo(null);
      setSuccessMsg('Profile photo updated!');
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        onClose();
      }, 900);
    } catch (err) {
      if (controller.signal.aborted) {
        setStage('idle');
        setUploadPct(null);
        setAttemptInfo(null);
        onClose();
        return;
      }
      setStage('idle');
      setUploadPct(null);
      setAttemptInfo(null);
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Failed to process and save profile photo.',
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      inFlightRef.current = false;
    }
  };

  const handleRemove = async () => {
    if (inFlightRef.current || busy) return;
    inFlightRef.current = true;
    clearCloseTimer();
    setStage('removing');
    setUploadPct(null);
    setError('');
    setSuccessMsg('');
    try {
      const res = await onRemove();
      if (res && res.ok === false) {
        setStage('idle');
        setError(res.error || 'Could not remove profile photo.');
        return;
      }
      setStage('success');
      setSuccessMsg('Profile photo removed.');
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        onClose();
      }, 750);
    } catch (err) {
      setStage('idle');
      setError(
        err instanceof Error && err.message ? err.message : 'Failed to remove profile photo.',
      );
    } finally {
      inFlightRef.current = false;
    }
  };

  if (!open) return null;

  const baseScale = Math.max(stageSize / imgSize.w, stageSize / imgSize.h);
  const renderW = imgSize.w * baseScale * crop.zoom;
  const renderH = imgSize.h * baseScale * crop.zoom;
  const tx = crop.offsetX * (stageSize * 0.48);
  const ty = crop.offsetY * (stageSize * 0.48);
  const cancelDisabled = stage === 'saving' || stage === 'removing';
  const saveDisabled = busy || !sourceUrl || stage === 'success';

  return (
    <div
      className="modal"
      data-testid="avatar-crop-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Profile Photo Editor"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) handleCancelOrClose();
      }}
    >
      <div className="card avatar-crop-card">
        <div className="avatar-crop-head">
          <h2>Profile Photo</h2>
          <button
            type="button"
            className="city3d-icon-btn avatar-crop-close-btn"
            aria-label="Close photo editor"
            disabled={cancelDisabled}
            onClick={handleCancelOrClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="avatar-crop-body">
          <p className="dim avatar-crop-desc">
            Upload a JPG, PNG, or WEBP photo (max 5 MB), then drag and zoom to fit the circular frame.
          </p>

          <div
            className={`avatar-crop-stage ${sourceUrl && !busy ? 'is-draggable' : ''}`}
            data-testid="avatar-crop-stage"
            style={{ width: stageSize, height: stageSize }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            {sourceUrl ? (
              <img
                src={sourceUrl}
                alt="Crop preview"
                draggable={false}
                data-testid="avatar-crop-img"
                data-rotation={crop.rotation ?? 0}
                className="avatar-crop-img"
                style={{
                  width: renderW,
                  height: renderH,
                  transform: `translate3d(calc(-50% + ${tx}px), calc(-50% + ${ty}px), 0) rotate(${crop.rotation ?? 0}deg)`,
                }}
              />
            ) : currentAvatarUrl ? (
              <img
                src={currentAvatarUrl}
                alt={`${username} current photo`}
                className="avatar-crop-current"
                referrerPolicy="no-referrer"
              />
            ) : (
              <DefaultPlayerAvatar size={stageSize - 8} label={username} />
            )}
            <div className="avatar-crop-ring" aria-hidden="true" />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            data-testid="avatar-file-input"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFilePicked(f);
              e.target.value = '';
            }}
          />

          <div className="avatar-crop-picker-row">
            <button
              type="button"
              className="btn sm"
              data-testid="avatar-choose-btn"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} />
              <span>{sourceUrl ? 'Choose Another Photo' : 'Upload Photo'}</span>
            </button>
            {sourceUrl && (
              <button
                type="button"
                className="btn sm ghost"
                data-testid="avatar-reset-btn"
                disabled={busy}
                onClick={() => setCrop({ zoom: 1.05, offsetX: 0, offsetY: 0, rotation: 0 })}
              >
                <RefreshCw size={14} />
                <span>Reset Crop</span>
              </button>
            )}
          </div>

          {sourceUrl && (
            <div className="avatar-zoom-row">
              <button
                type="button"
                className="avatar-zoom-step-btn"
                aria-label="Zoom out"
                disabled={busy || crop.zoom <= 1}
                onClick={() =>
                  setCrop((prev) =>
                    clampCropTransform({
                      zoom: Math.round((prev.zoom - 0.1) * 100) / 100,
                      offsetX: prev.offsetX,
                      offsetY: prev.offsetY,
                    }),
                  )
                }
              >
                <ZoomOut size={16} />
              </button>
              <input
                type="range"
                min="1"
                max="3"
                step="0.01"
                value={crop.zoom}
                disabled={busy}
                aria-label="Zoom profile photo"
                aria-valuetext={`${Math.round(crop.zoom * 100)}%`}
                data-testid="avatar-zoom-slider"
                onChange={(e) =>
                  setCrop((prev) =>
                    clampCropTransform({
                      zoom: Number(e.target.value),
                      offsetX: prev.offsetX,
                      offsetY: prev.offsetY,
                    }),
                  )
                }
              />
              <button
                type="button"
                className="avatar-zoom-step-btn"
                aria-label="Zoom in"
                disabled={busy || crop.zoom >= 3}
                onClick={() =>
                  setCrop((prev) =>
                    clampCropTransform({
                      zoom: Math.round((prev.zoom + 0.1) * 100) / 100,
                      offsetX: prev.offsetX,
                      offsetY: prev.offsetY,
                    }),
                  )
                }
              >
                <ZoomIn size={16} />
              </button>
              <span className="avatar-zoom-val" data-testid="avatar-zoom-value">
                {crop.zoom.toFixed(2)}×
              </span>
            </div>
          )}

          {stage === 'uploading' && (
            <div className="avatar-upload-status" data-testid="avatar-upload-status" aria-live="polite">
              <div className="avatar-upload-status-row">
                <span>
                  {attemptInfo && attemptInfo.attempt > 1
                    ? `Retrying save (${attemptInfo.attempt}/${attemptInfo.maxAttempts})…`
                    : 'Optimizing WebP photo…'}
                </span>
                <b>{uploadPct !== null ? `${uploadPct}%` : 'Compressing…'}</b>
              </div>
              <div className="avatar-upload-track">
                {uploadPct !== null ? (
                  <i className="avatar-upload-fill" style={{ width: `${uploadPct}%` }} />
                ) : (
                  <i className="avatar-upload-indeterminate" />
                )}
              </div>
            </div>
          )}

          {(stage === 'saving' || stage === 'removing') && (
            <div className="avatar-upload-status" data-testid="avatar-saving-status" aria-live="polite">
              <div className="avatar-upload-status-row">
                <span>{stage === 'removing' ? 'Removing profile photo…' : 'Saving photo…'}</span>
                <span className="avatar-stage-pill">Step {stage === 'saving' ? '2/2' : '1/1'}</span>
              </div>
              <div className="avatar-upload-track">
                <i className="avatar-upload-indeterminate" />
              </div>
            </div>
          )}

          {stage === 'success' && successMsg && (
            <div className="avatar-crop-success" data-testid="avatar-crop-success" role="status">
              <CheckCircle2 size={16} />
              <span>{successMsg}</span>
            </div>
          )}

          {error && (
            <p className="bad avatar-crop-err" data-testid="avatar-crop-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="avatar-crop-actions">
          {currentAvatarUrl && (
            <button
              type="button"
              className="btn sm red avatar-crop-remove-btn"
              data-testid="avatar-remove-btn"
              disabled={busy || stage === 'success'}
              onClick={() => void handleRemove()}
            >
              <Trash2 size={14} />
              <span>Remove</span>
            </button>
          )}
          <div className="avatar-crop-actions-main">
            <button
              type="button"
              className="btn sm ghost"
              data-testid="avatar-cancel-btn"
              disabled={cancelDisabled}
              onClick={handleCancelOrClose}
            >
              {stage === 'success' ? 'Done' : stage === 'uploading' ? 'Cancel' : 'Cancel'}
            </button>
            <button
              type="button"
              className="btn sm primary"
              data-testid="avatar-save-btn"
              disabled={saveDisabled}
              onClick={() => void handleSave()}
            >
              {stage === 'uploading'
                ? 'Compressing…'
                : stage === 'saving'
                  ? 'Saving…'
                  : error
                    ? 'Retry Save'
                    : 'Save Photo'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
