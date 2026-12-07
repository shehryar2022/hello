import React, { memo } from 'react';
import winterBannerImg from '../../assets/images/winter_festival_banner_1796664671963.jpg';
import snowmanCrestImg from '../../assets/images/winter_snowman_crest_1796664673189.jpg';
import {
  formatEventCountdown,
  resolveEffectiveEventStatus,
  WEEKLY_WINNER_BUDDY_COINS,
  type EventConfig,
} from '../../game/events';
import { Clock, ShieldCheck, Snowflake } from '../GameIcons';

interface WinterSceneBannerProps {
  event: EventConfig;
  serverNowMs: number;
  activeWeekLabel: string;
}

const SnowPineSvg: React.FC = () => (
  <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <path d="M14 2L6.5 12H11L5.2 19.5H12.5V25H15.5V19.5H22.8L17 12H21.5L14 2Z" fill="#38bdf8" fillOpacity="0.35" stroke="#e0f2fe" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M14 2L10.3 7H17.7L14 2Z" fill="#ffffff" fillOpacity="0.92" />
  </svg>
);

export const WinterSceneBanner: React.FC<WinterSceneBannerProps> = memo(({
  event,
  serverNowMs,
  activeWeekLabel,
}) => {
  const effectiveStatus = resolveEffectiveEventStatus(event, serverNowMs);
  const msUntilStart = Math.max(0, event.startAtMs - serverNowMs);
  const msUntilEnd = Math.max(0, event.endAtMs - serverNowMs);

  const countdownLabel =
    effectiveStatus === 'scheduled'
      ? 'Starts In (Server Clock)'
      : effectiveStatus === 'completed'
        ? 'Event Status'
        : effectiveStatus === 'paused'
          ? 'Schedule Paused'
          : 'Ends In (30-Day Timer)';

  const countdownValue =
    effectiveStatus === 'scheduled'
      ? formatEventCountdown(msUntilStart)
      : effectiveStatus === 'completed'
        ? 'Closed'
        : formatEventCountdown(msUntilEnd);

  const statusBadgeClass =
    effectiveStatus === 'active'
      ? 'winter-ev-badge winter-ev-badge--live'
      : effectiveStatus === 'completed'
        ? 'winter-ev-badge winter-ev-badge--ended'
        : 'winter-ev-badge';

  const statusText =
    effectiveStatus === 'active'
      ? 'Live Now · 30-Day Season'
      : effectiveStatus === 'scheduled'
        ? 'Upcoming Event'
        : effectiveStatus === 'paused'
          ? 'Temporarily Paused'
          : effectiveStatus === 'draft'
            ? 'Admin Draft'
            : 'Completed';

  return (
    <section className="winter-ev-banner" aria-label={event.title}>
      <div
        className="winter-ev-banner-media"
        style={{ backgroundImage: `url(${winterBannerImg})` }}
      >
        <div className="winter-ev-banner-scrim" aria-hidden="true" />
        <div className="winter-ev-banner-top-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className={statusBadgeClass}>
              <Snowflake size={13} />
              <span>{statusText}</span>
            </span>
            <span className="winter-ev-badge">
              <ShieldCheck size={13} />
              <span>No Login Handouts</span>
            </span>
          </div>
          <span className="winter-ev-badge">
            <span>{activeWeekLabel} · {WEEKLY_WINNER_BUDDY_COINS} BC Weekly Prize</span>
          </span>
        </div>

        <div className="winter-ev-banner-body">
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14 }}>
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: 16,
                overflow: 'hidden',
                border: '1px solid rgba(224,242,254,0.5)',
                flexShrink: 0,
                boxShadow: '0 8px 20px rgba(3,12,28,0.55)',
              }}
            >
              <img
                src={snowmanCrestImg}
                alt="Winter Festival Snowman Crest"
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
            </div>
            <div>
              <h2 className="winter-ev-title">☃️ {event.title}</h2>
              <p className="winter-ev-sub">{event.subtitle}</p>
            </div>
          </div>

          <div className="winter-ev-countdown-box" data-testid="winter-event-countdown">
            <span className="winter-ev-countdown-label">
              <Clock size={11} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }} />
              {countdownLabel}
            </span>
            <span className="winter-ev-countdown-val">{countdownValue}</span>
          </div>
        </div>
      </div>

      <div className="winter-ev-decor-strip">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <SnowPineSvg />
          <span>
            Schedule: {new Date(event.startAtMs).toUTCString().slice(0, 16)} –{' '}
            {new Date(event.endAtMs).toUTCString().slice(0, 16)} ({event.durationDays} Days)
          </span>
        </div>
        <span style={{ color: '#bae6fd' }}>
          Points are awarded strictly for verified missions &amp; quest chains
        </span>
      </div>
    </section>
  );
});
