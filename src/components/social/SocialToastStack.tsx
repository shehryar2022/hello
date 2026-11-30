import React, { memo } from 'react';
import type { SocialToastNotification } from '../../game/types';
import { NotifIcon, X } from '../GameIcons';
import { PlayerAvatar } from '../PlayerAvatar';

export interface SocialToastStackProps {
  toasts: SocialToastNotification[];
  onSelectToast: (toast: SocialToastNotification) => void;
  onDismiss: (id: string) => void;
}

const TIME_FMT = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});

export const SocialToastStack: React.FC<SocialToastStackProps> = memo(({
  toasts,
  onSelectToast,
  onDismiss,
}) => {
  if (!toasts.length) return null;

  return (
    <div
      className="social-toast-stack"
      role="region"
      aria-label="Social notifications"
      data-testid="social-toast-stack"
    >
      {toasts.slice(0, 3).map((t) => (
        <div
          key={t.id}
          role="button"
          tabIndex={0}
          className={`social-toast social-toast--${t.type}`}
          data-testid={`social-toast-${t.id}`}
          onClick={() => onSelectToast(t)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectToast(t);
            }
          }}
        >
          <div className="social-toast-avatar">
            <PlayerAvatar
              uid={t.fromUid || undefined}
              name={t.fromName || 'Player'}
              countryCode={t.fromCc}
              avatarUrl={t.fromAvatarUrl}
              size="sm"
              showCountryBadge={false}
            />
            <span className="social-toast-badge" aria-hidden="true">
              <NotifIcon type={t.type} size={11} />
            </span>
          </div>
          <div className="social-toast-body">
            <div className="social-toast-top">
              <strong className="social-toast-title">{t.title}</strong>
              {t.ms > 0 && <time className="social-toast-time">{TIME_FMT.format(new Date(t.ms))}</time>}
            </div>
            <p className="social-toast-preview">{t.preview}</p>
          </div>
          <button
            type="button"
            className="social-toast-close"
            aria-label="Dismiss notification"
            onClick={(e) => {
              e.stopPropagation();
              onDismiss(t.id);
            }}
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
});
