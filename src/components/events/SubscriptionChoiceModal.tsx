import React, { useState } from 'react';
import type { EligibleSevenDaySubscriptionOption } from '../../game/eventCrates';
import { CheckCircle2, Crown, X } from '../GameIcons';

interface SubscriptionChoiceModalProps {
  options: EligibleSevenDaySubscriptionOption[];
  busy: boolean;
  onConfirmChoice: (tier: string) => Promise<void>;
  onClose: () => void;
}

export const SubscriptionChoiceModal: React.FC<SubscriptionChoiceModalProps> = ({
  options,
  busy,
  onConfirmChoice,
  onClose,
}) => {
  const [selectedTier, setSelectedTier] = useState<string>(options[0]?.tier || 'monthly');

  return (
    <div
      className="crate3d-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Choose ONE 7-Day Subscription"
    >
      <div className="crate3d-modal" data-testid="subscription-choice-modal">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <div>
            <span className="winter-ev-badge">
              <Crown size={13} /> 50,000 Event Points Final Milestone
            </span>
            <h3 style={{ margin: '8px 0 3px', font: '900 20px/1.15 var(--d)' }}>
              Choose ONE 7-Day Subscription
            </h3>
            <p style={{ margin: 0, fontSize: 12.5, color: '#cfe9ff', lineHeight: 1.45 }}>
              Select exactly one eligible existing 7-day subscription below. Activation grants exactly 7 days (168 hours) from claim time and can only be claimed once per event period.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close subscription choice dialog"
            className="winter-ev-btn winter-ev-btn--ghost"
            style={{ padding: '7px 10px' }}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
          {options.map((opt) => {
            const active = selectedTier === opt.tier;
            return (
              <button
                key={opt.tier}
                type="button"
                data-testid={`sub-choice-${opt.tier}`}
                onClick={() => setSelectedTier(opt.tier)}
                style={{
                  textAlign: 'left',
                  padding: 14,
                  borderRadius: 16,
                  cursor: 'pointer',
                  background: active
                    ? 'linear-gradient(155deg, rgba(56, 189, 248, 0.28), rgba(37, 99, 235, 0.34))'
                    : 'rgba(9, 27, 52, 0.72)',
                  border: active
                    ? '2px solid rgba(186, 230, 253, 0.85)'
                    : '1px solid rgba(186, 230, 253, 0.24)',
                  color: '#f0f9ff',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 900, fontSize: 15 }}>{opt.title}</div>
                    <div style={{ fontSize: 11.5, color: '#93c5fd', marginTop: 2 }}>
                      {opt.subKind === 'account' ? 'Account Subscription Plan' : 'Queue Expansion Plan'} · Duration:{' '}
                      <b>{opt.durationLabel}</b> · {opt.badge}
                    </div>
                  </div>
                  <span className="winter-ev-badge">
                    {active ? <CheckCircle2 size={13} /> : null}
                    <span>{active ? 'Selected' : 'Select'}</span>
                  </span>
                </div>
                <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12, color: '#dbeafe', lineHeight: 1.45 }}>
                  {opt.benefits.map((perk: string, idx: number) => (
                    <li key={idx}>{perk}</li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
          <button type="button" className="winter-ev-btn winter-ev-btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="winter-ev-btn"
            data-testid="confirm-sub-choice-btn"
            disabled={busy || !selectedTier}
            onClick={() => void onConfirmChoice(selectedTier)}
          >
            <Crown size={14} />
            {busy ? 'Activating…' : 'Activate Selected 7-Day Plan'}
          </button>
        </div>
      </div>
    </div>
  );
};
