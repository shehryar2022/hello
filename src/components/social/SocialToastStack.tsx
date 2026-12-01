import React, { memo } from 'react';
import type { SocialToastNotification } from '../../game/types';
import { MessageSquare, NotifIcon, X } from '../GameIcons';
import { PlayerAvatar } from '../PlayerAvatar';

export interface SocialToastStackProps {
  toasts: SocialToastNotification[];
  liveAvatarByUid?: Record<string, string>;
  onSelectToast: (toast: SocialToastNotification) => void;
  onDismiss: (id: string) => void;
}

const TIME_FMT = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});

export const SocialToastStack: React.FC<SocialToastStackProps> = memo(({
  toasts,
  liveAvatarByUid,
  onSelectToast,
  onDismiss,
}) => {
  if (!toasts.length) return null;

  const dmToasts = toasts.filter((t) => t.type === 'dm').slice(0, 2);
  const otherToasts = toasts.filter((t) => t.type !== 'dm').slice(0, 3);

  const resolveAvatar = (t: SocialToastNotification): string | undefined => {
    if (t.fromUid && liveAvatarByUid && Object.prototype.hasOwnProperty.call(liveAvatarByUid, t.fromUid)) {
      return liveAvatarByUid[t.fromUid];
    }
    return t.fromAvatarUrl;
  };

  return (
    <>
      {dmToasts.length > 0 && (
        <div
          className="dm-top-popup-stack"
          role="region"
          aria-live="polite"
          aria-label="New message alert"
          data-testid="dm-top-popup-stack"
        >
          {dmToasts.map((t) => {
            const count = Math.max(1, t.count || 1);
            return (
              <div
                key={t.id}
                role="button"
                tabIndex={0}
                className="dm-top-popup"
                data-testid="dm-top-popup"
                onClick={() => onSelectToast(t)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectToast(t);
                  }
                }}
              >
                <div className="dm-top-popup-head">
                  <span className="dm-top-popup-pill">
                    <MessageSquare size={12} />
                    <span>NEW MESSAGE!</span>
                  </span>
                  {count > 1 && (
                    <span className="dm-top-popup-unread" data-testid="dm-top-popup-count">
                      {count} unread
                    </span>
                  )}
                  {t.ms > 0 && (
                    <time className="dm-top-popup-time">{TIME_FMT.format(new Date(t.ms))}</time>
                  )}
                  <button
                    type="button"
                    className="dm-top-popup-close"
                    data-testid="dm-top-popup-close"
                    aria-label="Dismiss new message popup"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDismiss(t.id);
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="dm-top-popup-main">
                  <PlayerAvatar
                    uid={t.fromUid || undefined}
                    name={t.fromName || 'Player'}
                    countryCode={t.fromCc}
                    avatarUrl={resolveAvatar(t)}
                    isAuthoritativeUrl={Boolean(
                      t.fromUid && liveAvatarByUid && Object.prototype.hasOwnProperty.call(liveAvatarByUid, t.fromUid),
                    )}
                    size="sm"
                    showCountryBadge={false}
                  />
                  <div className="dm-top-popup-copy">
                    <strong className="dm-top-popup-sender">{t.fromName || t.title}</strong>
                    <p className="dm-top-popup-preview">{t.preview}</p>
                  </div>
                  <button
                    type="button"
                    className="dm-top-popup-view-btn"
                    data-testid="dm-top-popup-view"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectToast(t);
                    }}
                  >
                    VIEW
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {otherToasts.length > 0 && (
        <div
          className="social-toast-stack"
          role="region"
          aria-label="Social notifications"
          data-testid="social-toast-stack"
        >
          {otherToasts.map((t) => (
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
                  avatarUrl={resolveAvatar(t)}
                  isAuthoritativeUrl={Boolean(
                    t.fromUid && liveAvatarByUid && Object.prototype.hasOwnProperty.call(liveAvatarByUid, t.fromUid),
                  )}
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
      )}
    </>
  );
});
