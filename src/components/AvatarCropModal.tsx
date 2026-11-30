import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  clampCropTransform,
  renderCroppedAvatarDataUrl,
  validateAvatarFile,
  type AvatarCropTransform,
} from '../services/avatarService';
import { RefreshCw, Trash2, Upload, X, ZoomIn, ZoomOut } from './GameIcons';
import { DefaultPlayerAvatar } from './PlayerAvatar';

interface AvatarCropModalProps {
  open: boolean;
  currentAvatarUrl: string | null;
  username: string;
  onSave: (dataUrl: string) => Promise<void>;
  onRemove: () => Promise<void>;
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

  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 1, h: 1 });
  const [crop, setCrop] = useState<AvatarCropTransform>({ zoom: 1.1, offsetX: 0, offsetY: 0 });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      setSourceUrl(null);
      loadedImgRef.current = null;
      setCrop({ zoom: 1.1, offsetX: 0, offsetY: 0 });
      setError('');
      setSaving(false);
    }
  }, [open]);

  const handleFilePicked = useCallback((file: File | undefined) => {
    setError('');
    const check = validateAvatarFile(file);
    if (!check.ok) {
      setError(check.reason || 'Invalid image file.');
      return;
    }
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        setError('Unable to read image file.');
        return;
      }
      const img = new Image();
      img.onload = () => {
        loadedImgRef.current = img;
        setImgSize({ w: Math.max(1, img.width), h: Math.max(1, img.height) });
        setSourceUrl(result);
        setCrop({ zoom: 1.05, offsetX: 0, offsetY: 0 });
      };
      img.onerror = () => {
        setError('Selected file could not be decoded as an image.');
      };
      img.src = result;
    };
    reader.onerror = () => {
      setError('Unable to read selected file.');
    };
    reader.readAsDataURL(file);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!sourceUrl) return;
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
    if (!start) return;
    const dx = (e.clientX - start.x) / 140;
    const dy = (e.clientY - start.y) / 140;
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

  const handleSave = async () => {
    if (!loadedImgRef.current) {
      setError('Choose a photo first before saving.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const dataUrl = renderCroppedAvatarDataUrl(loadedImgRef.current, crop);
      await onSave(dataUrl);
      onClose();
    } catch {
      setError('Failed to process and save profile photo.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    setSaving(true);
    setError('');
    try {
      await onRemove();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const viewportSize = 216;
  const baseScale = Math.max(viewportSize / imgSize.w, viewportSize / imgSize.h);
  const renderW = imgSize.w * baseScale * crop.zoom;
  const renderH = imgSize.h * baseScale * crop.zoom;
  const tx = crop.offsetX * (viewportSize * 0.48);
  const ty = crop.offsetY * (viewportSize * 0.48);

  return (
    <div
      className="modal"
      data-testid="avatar-crop-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Profile Photo Editor"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="card avatar-crop-card">
        <div className="avatar-crop-head">
          <h2>Profile Photo</h2>
          <button
            type="button"
            className="city3d-icon-btn"
            aria-label="Close photo editor"
            disabled={saving}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
        <p className="dim" style={{ margin: '2px 0 12px' }}>
          Upload a JPG, PNG, or WEBP photo (max 5 MB), then drag and zoom to fit the circular frame.
        </p>

        <div
          className={`avatar-crop-stage ${sourceUrl ? 'is-draggable' : ''}`}
          style={{ width: viewportSize, height: viewportSize }}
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
              className="avatar-crop-img"
              style={{
                width: renderW,
                height: renderH,
                transform: `translate3d(calc(-50% + ${tx}px), calc(-50% + ${ty}px), 0)`,
              }}
            />
          ) : currentAvatarUrl ? (
            <img
              src={currentAvatarUrl}
              alt={`${username} current photo`}
              className="avatar-crop-current"
            />
          ) : (
            <DefaultPlayerAvatar size={viewportSize - 8} label={username} />
          )}
          <div className="avatar-crop-ring" aria-hidden="true" />
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          data-testid="avatar-file-input"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFilePicked(f);
            e.target.value = '';
          }}
        />

        <div className="avatar-crop-picker-row">
          <button
            type="button"
            className="btn sm"
            disabled={saving}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} />
            <span>{sourceUrl ? 'Choose Another Photo' : 'Upload Photo'}</span>
          </button>
          {sourceUrl && (
            <button
              type="button"
              className="btn sm ghost"
              disabled={saving}
              onClick={() => setCrop({ zoom: 1.05, offsetX: 0, offsetY: 0 })}
            >
              <RefreshCw size={14} />
              <span>Reset Crop</span>
            </button>
          )}
        </div>

        {sourceUrl && (
          <div className="avatar-zoom-row">
            <ZoomOut size={15} color="var(--mu)" />
            <input
              type="range"
              min="1"
              max="3"
              step="0.05"
              value={crop.zoom}
              aria-label="Zoom profile photo"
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
            <ZoomIn size={15} color="var(--mu)" />
            <span className="avatar-zoom-val">{crop.zoom.toFixed(1)}×</span>
          </div>
        )}

        {error && (
          <p className="bad avatar-crop-err" role="alert">
            {error}
          </p>
        )}

        <div className="avatar-crop-actions">
          {currentAvatarUrl && (
            <button
              type="button"
              className="btn sm red"
              data-testid="avatar-remove-btn"
              disabled={saving}
              onClick={() => void handleRemove()}
            >
              <Trash2 size={14} />
              <span>Remove</span>
            </button>
          )}
          <button
            type="button"
            className="btn sm ghost"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn sm primary"
            data-testid="avatar-save-btn"
            disabled={saving || !sourceUrl}
            onClick={() => void handleSave()}
          >
            {saving ? 'Saving…' : 'Save Photo'}
          </button>
        </div>
      </div>
    </div>
  );
};
