import React, { useEffect, useState } from 'react';
import {
  CHANGELOG_ENTRIES,
  CURRENT_APP_VERSION,
  hasUnreadChangelog,
  type ChangelogCategory,
} from '../game/changelog';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Heart,
  Info,
  Megaphone,
  Settings,
  Star,
  Trash2,
  Wrench,
} from './GameIcons';

interface WhatsNewPanelProps {
  viewedVersion?: string;
  onMarkViewed: (version: string) => void;
  onBack?: () => void;
}

export const WhatsNewPanel: React.FC<WhatsNewPanelProps> = ({
  viewedVersion,
  onMarkViewed,
  onBack,
}) => {
  const [selectedVer, setSelectedVer] = useState(CURRENT_APP_VERSION);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(
    () => CHANGELOG_ENTRIES[0]?.sections[0]?.items[0]?.id ?? null,
  );
  const isUnread = hasUnreadChangelog(viewedVersion);

  useEffect(() => {
    if (hasUnreadChangelog(viewedVersion)) {
      onMarkViewed(CURRENT_APP_VERSION);
    }
  }, [viewedVersion, onMarkViewed]);

  const activeEntry =
    CHANGELOG_ENTRIES.find((e) => e.version === selectedVer) || CHANGELOG_ENTRIES[0];

  const renderSectionIcon = (cat: ChangelogCategory) => {
    if (cat === 'features') {
      return <Star size={16} color="#f59e0b" fill="#f59e0b" />;
    }
    if (cat === 'improvements') {
      return <Settings size={16} color="#2563eb" />;
    }
    if (cat === 'removed') {
      return <Trash2 size={16} color="#dc2626" />;
    }
    if (cat === 'notices') {
      return <Info size={16} color="#d97706" />;
    }
    return <Wrench size={16} color="#4f46e5" />;
  };

  const renderItemBadgeIcon = (cat: ChangelogCategory) => {
    if (cat === 'features') {
      return <Star size={17} color="#2563eb" />;
    }
    if (cat === 'improvements') {
      return <Settings size={17} color="#2563eb" />;
    }
    if (cat === 'removed') {
      return <Trash2 size={17} color="#dc2626" />;
    }
    if (cat === 'notices') {
      return <Info size={17} color="#d97706" />;
    }
    return <Wrench size={17} color="#6366f1" />;
  };

  const handleClose = () => {
    onMarkViewed(CURRENT_APP_VERSION);
    onBack?.();
  };

  return (
    <div className="wn-shell" data-testid="whats-new-panel">
      <div className="wn-header-row">
        <div className="wn-header-left">
          {onBack && (
            <button
              type="button"
              className="ref-back-btn"
              aria-label="Back to Home"
              onClick={handleClose}
            >
              <ArrowLeft size={17} />
            </button>
          )}
          <div>
            <h2>What&apos;s New</h2>
            <small>Latest game updates &amp; release notes</small>
          </div>
        </div>
        <div className="wn-header-ic" aria-hidden="true">
          <Megaphone size={18} color="#2563eb" />
        </div>
      </div>

      {CHANGELOG_ENTRIES.length > 1 && (
        <div className="ref-pill-tabs" role="tablist" aria-label="Release versions">
          {CHANGELOG_ENTRIES.map((entry) => (
            <button
              key={entry.version}
              type="button"
              role="tab"
              aria-selected={activeEntry.version === entry.version}
              className={`ref-pill-tab ${activeEntry.version === entry.version ? 'on' : ''}`}
              onClick={() => {
                setSelectedVer(entry.version);
                setExpandedItemId(entry.sections[0]?.items[0]?.id || null);
              }}
            >
              v{entry.version}
            </button>
          ))}
        </div>
      )}

      <div className="wn-hero-banner">
        <span className="wn-badge-new">
          {activeEntry.version === CURRENT_APP_VERSION && isUnread ? 'New' : activeEntry.badgeLabel}
        </span>
        <h3>{activeEntry.title}</h3>
        <p>{activeEntry.summary}</p>
        <div className="wn-date-row">
          <Calendar size={14} color="#2563eb" />
          <span>{activeEntry.releaseDate}</span>
        </div>
      </div>

      <div className="wn-sections">
        {activeEntry.sections.map((section) => (
          <section key={`${section.category}-${section.title}`} className="wn-section">
            <div className="wn-sec-title">
              {renderSectionIcon(section.category)}
              <h4>{section.title}</h4>
            </div>
            <div className="wn-items-list">
              {section.items.map((item) => {
                const isOpen = expandedItemId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`wn-item-card ${isOpen ? 'is-open' : ''}`}
                    aria-expanded={isOpen}
                    onClick={() =>
                      setExpandedItemId((cur) => (cur === item.id ? null : item.id))
                    }
                  >
                    <div className="wn-item-main">
                      <span className={`wn-item-ic wn-item-ic--${section.category}`}>
                        {renderItemBadgeIcon(section.category)}
                      </span>
                      <span className="wn-item-copy">
                        <b>{item.title}</b>
                        <small>{isOpen ? item.description : item.description.slice(0, 74) + (item.description.length > 74 ? '…' : '')}</small>
                      </span>
                      <span className="wn-item-chev">
                        {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <div className="wn-footer-note">
        <span className="wn-heart-ic" aria-hidden="true">
          <Heart size={18} color="#ef4444" fill="#ef4444" />
        </span>
        <span>Keep playing and enjoy the new update!</span>
      </div>

      {onBack && (
        <div className="wn-close-row">
          <button
            type="button"
            className="btn primary wn-close-btn"
            data-testid="whats-new-close-btn"
            onClick={handleClose}
          >
            <CheckCircle2 size={16} />
            <span>Got It</span>
          </button>
        </div>
      )}
    </div>
  );
};
