import React, { useEffect, useRef, useState } from 'react';
import {
  EVENT_ITEMS_BY_ID,
  type EventCrateDef,
  type EventCrateDropEntry,
} from '../../game/eventCrates';
import { COSMETIC_BY_ID } from '../../game/cosmetics';
import type { EventMutationResponse } from '../../firebase/api';
import { CheckCircle2, Gift, Sparkles, X } from '../GameIcons';
import { Crate3DVisual } from './Crate3DVisual';

interface Crate3DModalProps {
  crate: EventCrateDef;
  ownedCount: number;
  animationsAllowed: boolean;
  busy: boolean;
  onOpenCrate: (crateId: EventCrateDef['id']) => Promise<EventMutationResponse | null>;
  onClose: () => void;
}

type ModalPhase = 'inspect' | 'shaking' | 'burst' | 'opened';

function formatDropDetails(drop: EventCrateDropEntry): string[] {
  const parts: string[] = [];
  if (drop.diamonds) parts.push(`+${drop.diamonds} Diamonds`);
  if (drop.cash) parts.push(`+$${drop.cash.toLocaleString('en-US')}`);
  if (drop.items) {
    for (const [id, qty] of Object.entries(drop.items)) {
      const def = EVENT_ITEMS_BY_ID.get(id);
      parts.push(`${qty}× ${def?.name || id}`);
    }
  }
  if (drop.stickerGrantCount) parts.push(`+${drop.stickerGrantCount} Sticker${drop.stickerGrantCount > 1 ? 's' : ''}`);
  if (drop.cosmeticIds?.length) {
    for (const cid of drop.cosmeticIds) {
      parts.push(`Cosmetic: ${COSMETIC_BY_ID.get(cid)?.name || cid}`);
    }
  }
  return parts;
}

export const Crate3DModal: React.FC<Crate3DModalProps> = ({
  crate,
  ownedCount,
  animationsAllowed,
  busy,
  onOpenCrate,
  onClose,
}) => {
  const [phase, setPhase] = useState<ModalPhase>('inspect');
  const [result, setResult] = useState<EventMutationResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const id of timersRef.current) window.clearTimeout(id);
      timersRef.current = [];
    };
  }, []);

  const clearTimers = () => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  };

  const handleStartOpen = async () => {
    if (busy || ownedCount <= 0) return;
    setErrorMsg('');
    setResult(null);
    clearTimers();

    if (animationsAllowed) {
      setPhase('shaking');
    }

    const res = await onOpenCrate(crate.id);
    if (!res || !res.ok || !res.drop) {
      setPhase('inspect');
      setErrorMsg(res?.error || 'Could not open crate.');
      return;
    }

    setResult(res);
    if (!animationsAllowed) {
      setPhase('opened');
      return;
    }

    setPhase('burst');
    const tId = window.setTimeout(() => {
      setPhase('opened');
    }, 520);
    timersRef.current.push(tId);
  };

  const handleSkipAnimation = () => {
    clearTimers();
    if (result?.drop) {
      setPhase('opened');
    }
  };

  const totalBps = crate.pool.reduce((sum, entry) => sum + entry.weightBps, 0);

  return (
    <div className="crate3d-modal-backdrop" role="dialog" aria-modal="true" aria-label={crate.name}>
      <div className="crate3d-modal" data-testid="crate-3d-modal">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <div>
            <span className="winter-ev-badge">
              Tier {crate.tierOrder} · {crate.rarity} · {crate.shortTheme}
            </span>
            <h3 style={{ margin: '8px 0 3px', font: '900 20px/1.15 var(--d)' }}>{crate.name}</h3>
            <p style={{ margin: 0, fontSize: 12.5, color: '#cfe9ff', lineHeight: 1.45 }}>
              {crate.description}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close crate dialog"
            className="winter-ev-btn winter-ev-btn--ghost"
            style={{ padding: '7px 10px' }}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            marginTop: 14,
            padding: 16,
            borderRadius: 18,
            background: 'rgba(7, 21, 42, 0.72)',
            border: '1px solid rgba(186, 230, 253, 0.25)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <Crate3DVisual
            crate={crate}
            size="lg"
            stage={phase === 'inspect' ? 'sealed' : phase}
          />

          <div style={{ fontSize: 12.5, color: '#bae6fd', textAlign: 'center' }}>
            Owned in Event Vault: <b>{ownedCount}</b> crate{ownedCount === 1 ? '' : 's'} · Unlocked at{' '}
            <b>{crate.pointsRequired.toLocaleString('en-US')}</b> Event Points
          </div>

          {errorMsg && (
            <div style={{ fontSize: 12, color: '#fda4af', fontWeight: 700, textAlign: 'center' }}>
              {errorMsg}
            </div>
          )}

          {phase === 'shaking' || phase === 'burst' ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 13, fontWeight: 800, color: '#e0f2fe' }}>
                <Sparkles size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                {phase === 'shaking' ? 'Contacting server RNG vault…' : 'Opening 3D Supply Seal…'}
              </span>
              {result?.drop && (
                <button
                  type="button"
                  className="winter-ev-btn winter-ev-btn--ghost"
                  onClick={handleSkipAnimation}
                >
                  Skip
                </button>
              )}
            </div>
          ) : phase === 'opened' && result?.drop ? (
            <div
              data-testid="crate-open-result"
              style={{
                width: '100%',
                padding: 12,
                borderRadius: 14,
                background: 'rgba(16, 185, 129, 0.16)',
                border: '1px solid rgba(110, 231, 183, 0.5)',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 900, color: '#d1fae5', marginBottom: 4 }}>
                <CheckCircle2 size={15} style={{ display: 'inline', verticalAlign: '-3px', marginRight: 5 }} />
                Server-Verified Reward Rolled!
              </div>
              <div style={{ fontSize: 14, fontWeight: 800, color: '#ffffff' }}>{result.drop.label}</div>
              <div style={{ fontSize: 11.5, color: '#bae6fd', marginTop: 4 }}>
                {result.applied?.cashGranted ? `+$${result.applied.cashGranted.toLocaleString('en-US')} Cash · ` : ''}
                {result.applied?.diamondsGranted ? `+${result.applied.diamondsGranted} Diamonds · ` : ''}
                {Object.entries(result.applied?.itemsGranted || {})
                  .map(([id, qty]) => `+${qty}× ${EVENT_ITEMS_BY_ID.get(id)?.name || id}`)
                  .join(' · ')}
                {result.applied?.stickersGranted?.length
                  ? ` · +${result.applied.stickersGranted.length} Sticker(s)`
                  : ''}
                {result.applied?.cosmeticsGranted?.length
                  ? ` · +Cosmetic Unlocked`
                  : ''}
              </div>
            </div>
          ) : null}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {ownedCount > 0 && (
              <button
                type="button"
                className="winter-ev-btn"
                data-testid="confirm-open-crate-btn"
                disabled={busy || phase === 'shaking' || phase === 'burst'}
                onClick={() => void handleStartOpen()}
              >
                <Gift size={14} />
                {phase === 'opened' ? `Open Another (${ownedCount} left)` : `Open ${crate.name}`}
              </button>
            )}
            <button type="button" className="winter-ev-btn winter-ev-btn--ghost" onClick={onClose}>
              Done
            </button>
          </div>
        </div>

        {/* Pre-Open Reward Pool & Exact Drop Probabilities */}
        <div style={{ marginTop: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h4 style={{ margin: 0, font: '800 14px/1.2 var(--d)' }}>
              Verified Reward Pool &amp; Drop Probabilities
            </h4>
            <span style={{ fontSize: 11.5, color: '#93c5fd', fontWeight: 700 }}>
              Total: {(totalBps / 100).toFixed(2)}%
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {crate.pool.map((entry) => {
              const isWon = phase === 'opened' && result?.drop?.dropId === entry.dropId;
              const pct = (entry.weightBps / 100).toFixed(2);
              const details = formatDropDetails(entry);
              return (
                <div
                  key={entry.dropId}
                  className="crate3d-odds-row"
                  style={
                    isWon
                      ? {
                          borderColor: 'rgba(110, 231, 183, 0.72)',
                          background: 'rgba(16, 185, 129, 0.22)',
                        }
                      : undefined
                  }
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 800, color: '#ffffff' }}>{entry.label}</div>
                    <div style={{ fontSize: 11, color: '#93c5fd' }}>{details.join(' · ')}</div>
                  </div>
                  <span className="winter-ev-badge" style={{ flexShrink: 0 }}>
                    {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
