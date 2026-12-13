import React, { useEffect, useState } from 'react';
import { Activity, RotateCcw, Sliders } from './GameIcons';
import { DEFAULT_GRAPHICS_SETTINGS, normalizeGraphicsSettings } from '../game/graphics';
import type { GraphicsSettings, UiAnimationQuality } from '../game/types';

interface GraphicsSettingsPanelProps {
  settings: GraphicsSettings;
  onApply: (next: GraphicsSettings) => void;
  onCancel?: () => void;
}

export const GraphicsSettingsPanel: React.FC<GraphicsSettingsPanelProps> = ({ settings, onApply, onCancel }) => {
  const [draft, setDraft] = useState<GraphicsSettings>(() => normalizeGraphicsSettings(settings));
  useEffect(() => setDraft(normalizeGraphicsSettings(settings)), [settings]);

  const update = <K extends keyof GraphicsSettings>(key: K, value: GraphicsSettings[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const isDirty = JSON.stringify(draft) !== JSON.stringify(settings);

  return (
    <div className="gfx-panel" data-testid="graphics-settings-panel">
      <div className="gfx-section">
        <div className="gfx-sec-head">
          <Sliders size={14} color="var(--vio)" />
          <b>Interface Effects</b>
          <small>Visual effects for menus and interface elements</small>
        </div>
        <label className="gfx-field">
          <span>UI Animation Quality</span>
          <select
            className="inp gfx-select"
            value={draft.uiAnimationQuality || 'high'}
            onChange={(event) => update('uiAnimationQuality', event.target.value as UiAnimationQuality)}
          >
            <option value="low">Low · Minimal</option>
            <option value="medium">Medium · Balanced</option>
            <option value="high">High · Full effects</option>
          </select>
        </label>
      </div>

      <div className="gfx-toggles">
        {([
          ['uiEffectsEnabled', 'UI Shimmer & Glow Effects'],
          ['reducedMotion', 'Reduced Motion Accessibility'],
        ] as const).map(([key, label]) => {
          const active = Boolean(draft[key]);
          return (
            <button
              key={key}
              type="button"
              className={`gfx-toggle${active ? ' on' : ''}`}
              aria-pressed={active}
              onClick={() => update(key, !active)}
            >
              <span>{label}</span>
              <b>{active ? 'ON' : 'OFF'}</b>
            </button>
          );
        })}
      </div>

      <div className="acts" style={{ marginTop: 12 }}>
        <button type="button" className="btn gold" onClick={() => onApply(normalizeGraphicsSettings(draft))}>
          <Sliders size={14} />
          <span>{isDirty ? 'Apply Interface Settings' : 'Applied'}</span>
        </button>
        <button type="button" className="btn" onClick={() => {
          const defaults = { ...DEFAULT_GRAPHICS_SETTINGS };
          setDraft(defaults);
          onApply(defaults);
        }}>
          <RotateCcw size={14} />
          <span>Reset Default</span>
        </button>
        {onCancel && (
          <button type="button" className="btn sm" onClick={() => {
            setDraft(normalizeGraphicsSettings(settings));
            onCancel();
          }}>
            <Activity size={13} />
            <span>Cancel</span>
          </button>
        )}
      </div>
    </div>
  );
};
